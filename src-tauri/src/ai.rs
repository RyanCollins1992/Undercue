//! Local AI gateway for the optional writing assistant.
//!
//! The single place where Undercue talks to a language model. It is deliberately
//! limited to the presenter's own computer:
//!   * only `http://127.0.0.1`, `http://localhost` or `http://[::1]` endpoints
//!     are accepted (Ollama, Foundry Local, LM Studio …),
//!   * the HTTP client is built WITHOUT TLS support and with proxies disabled,
//!     so it cannot reach a cloud service even if asked to,
//!   * requests have size limits and timeouts; replies have a size limit,
//!   * the webview never makes network calls itself (CSP unchanged).
//!
//! A small local log (`ai-log.jsonl`) records model, timings, token counts and
//! whether a suggestion was accepted — not the text, unless the user opts in.

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

const MAX_REQUEST_BYTES: usize = 256 * 1024;
const MAX_LOG_BYTES: u64 = 2 * 1024 * 1024;

#[derive(Deserialize, Serialize, Clone)]
pub struct Msg {
    role: String,
    content: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatRequest {
    endpoint: String,
    model: String,
    messages: Vec<Msg>,
    temperature: f64,
    max_tokens: u32,
    schema: Option<Value>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatResponse {
    content: String,
    finish_reason: String,
    prompt_tokens: Option<u64>,
    completion_tokens: Option<u64>,
    ms: u64,
}

/// Accepts only plain-HTTP loopback endpoints and returns `http://host:port`.
pub fn local_base(endpoint: &str) -> Result<String, String> {
    let e = endpoint.trim().trim_end_matches('/');
    let e = e.strip_suffix("/v1").unwrap_or(e);
    let rest = e
        .strip_prefix("http://")
        .ok_or("Only local http:// addresses on this computer are allowed (for example http://127.0.0.1:11434).")?;
    let (host, port) = if let Some(r) = rest.strip_prefix("[::1]") {
        ("[::1]", r.strip_prefix(':').unwrap_or(""))
    } else {
        match rest.rsplit_once(':') {
            Some((h, p)) => (h, p),
            None => (rest, ""),
        }
    };
    if !matches!(host, "127.0.0.1" | "localhost" | "[::1]") {
        return Err("For privacy, Undercue only connects to an AI model running on this computer (127.0.0.1 or localhost).".into());
    }
    let port: u16 = port.parse().map_err(|_| "The address needs a port number, for example http://127.0.0.1:11434.".to_string())?;
    if port == 0 {
        return Err("Invalid port.".into());
    }
    Ok(format!("http://{host}:{port}"))
}

fn agent(timeout: Duration) -> ureq::Agent {
    ureq::Agent::config_builder()
        .timeout_global(Some(timeout))
        .proxy(None) // never route local traffic through a proxy
        .http_status_as_error(false)
        .build()
        .into()
}

fn friendly(base: &str, e: ureq::Error) -> String {
    let s = e.to_string();
    if s.contains("refused") || s.contains("Connection") || s.contains("connect") {
        format!("Could not reach a local AI model at {base}. Is Ollama running? (Start it from the Start menu, then try again.)")
    } else if s.to_lowercase().contains("timeout") || s.to_lowercase().contains("timed out") {
        "The local model took too long to answer. Try a smaller model or a shorter section.".into()
    } else {
        format!("Local AI request failed: {s}")
    }
}

fn api_error(body: &Value, status: u16) -> String {
    let msg = body
        .pointer("/error/message")
        .or_else(|| body.get("error"))
        .and_then(|v| v.as_str())
        .unwrap_or("unknown error");
    if status == 404 && msg.contains("not found") {
        format!("{msg}. Download it first, e.g. `ollama pull phi4-mini`.")
    } else {
        format!("The local model returned an error ({status}): {msg}")
    }
}

/// Lists the models available at the local endpoint (OpenAI-compatible /v1/models).
#[tauri::command]
pub async fn ai_models(endpoint: String) -> Result<Vec<String>, String> {
    let base = local_base(&endpoint)?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut resp = agent(Duration::from_secs(6))
            .get(&format!("{base}/v1/models"))
            .call()
            .map_err(|e| friendly(&base, e))?;
        let status = resp.status().as_u16();
        let body: Value = resp.body_mut().read_json().map_err(|e| e.to_string())?;
        if status >= 400 {
            return Err(api_error(&body, status));
        }
        let mut ids: Vec<String> = body
            .get("data")
            .and_then(|d| d.as_array())
            .map(|a| a.iter().filter_map(|m| m.get("id").and_then(|i| i.as_str()).map(String::from)).collect())
            .unwrap_or_default();
        ids.sort();
        Ok(ids)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Sends one chat request to the local model and returns the reply.
#[tauri::command]
pub async fn ai_chat(request: ChatRequest) -> Result<ChatResponse, String> {
    let base = local_base(&request.endpoint)?;
    if request.model.trim().is_empty() || request.model.len() > 200 {
        return Err("Choose a model in Settings → AI assistant.".into());
    }
    let mut body = json!({
        "model": request.model,
        "messages": request.messages,
        "temperature": request.temperature.clamp(0.0, 1.0),
        "max_tokens": request.max_tokens.min(4000),
        "stream": false,
    });
    if let Some(schema) = request.schema {
        body["response_format"] = json!({
            "type": "json_schema",
            "json_schema": { "name": "cue_output", "strict": true, "schema": schema }
        });
    }
    let bytes = serde_json::to_vec(&body).map_err(|e| e.to_string())?;
    if bytes.len() > MAX_REQUEST_BYTES {
        return Err("This section is too long to send to the model in one go.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let started = Instant::now();
        let mut resp = agent(Duration::from_secs(180))
            .post(&format!("{base}/v1/chat/completions"))
            .header("Content-Type", "application/json")
            .send(&bytes[..])
            .map_err(|e| friendly(&base, e))?;
        let status = resp.status().as_u16();
        let reply: Value = resp
            .body_mut()
            .with_config()
            .limit(4 * 1024 * 1024)
            .read_json()
            .map_err(|e| format!("Could not read the model's reply: {e}"))?;
        if status >= 400 {
            return Err(api_error(&reply, status));
        }
        let choice = reply.pointer("/choices/0").ok_or("The model's reply had no content.")?;
        Ok(ChatResponse {
            content: choice.pointer("/message/content").and_then(|v| v.as_str()).unwrap_or("").to_string(),
            finish_reason: choice.get("finish_reason").and_then(|v| v.as_str()).unwrap_or("stop").to_string(),
            prompt_tokens: reply.pointer("/usage/prompt_tokens").and_then(|v| v.as_u64()),
            completion_tokens: reply.pointer("/usage/completion_tokens").and_then(|v| v.as_u64()),
            ms: started.elapsed().as_millis() as u64,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Appends one entry to the local AI log (rotated at 2 MB).
#[tauri::command]
pub fn ai_log(app: AppHandle, entry: Value) -> Result<(), String> {
    if !entry.is_object() {
        return Err("Invalid log entry".into());
    }
    let line = serde_json::to_string(&entry).map_err(|e| e.to_string())?;
    if line.len() > 64 * 1024 {
        return Err("Log entry too large".into());
    }
    let dir = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let file = dir.join("ai-log.jsonl");
    if fs::metadata(&file).map(|m| m.len() > MAX_LOG_BYTES).unwrap_or(false) {
        let _ = fs::rename(&file, dir.join("ai-log.1.jsonl"));
    }
    let mut f = OpenOptions::new().create(true).append(true).open(&file).map_err(|e| e.to_string())?;
    writeln!(f, "{line}").map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::local_base;

    #[test]
    fn only_loopback_http_endpoints_are_allowed() {
        assert_eq!(local_base("http://127.0.0.1:11434").unwrap(), "http://127.0.0.1:11434");
        assert_eq!(local_base("http://localhost:11434/v1/").unwrap(), "http://localhost:11434");
        assert_eq!(local_base("http://[::1]:5272").unwrap(), "http://[::1]:5272");
        assert!(local_base("https://api.openai.com").is_err());
        assert!(local_base("http://api.openai.com:80").is_err());
        assert!(local_base("http://127.0.0.1.evil.com:80").is_err());
        assert!(local_base("http://localhost@evil.com:80").is_err());
        assert!(local_base("http://192.168.1.5:11434").is_err());
        assert!(local_base("http://127.0.0.1").is_err());
        assert!(local_base("file:///etc/passwd").is_err());
    }
}
