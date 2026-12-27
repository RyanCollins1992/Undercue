//! Local AI gateway for the optional writing assistant.
//!
//! The single place where Undercue talks to a language model. It is deliberately
//! limited to the presenter's own computer:
//!   * only `http://127.0.0.1`, `http://localhost` or `http://[::1]` endpoints
//!     are accepted (Ollama, Foundry Local, LM Studio …),
//!   * redirects are refused, proxies are disabled and the HTTP client is built
//!     WITHOUT TLS support, so a reply cannot send it to another address,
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

use crate::local_model::{is_cloud_name, runs_elsewhere, REFUSED};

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
        .max_redirects(0) // never follow a reply that points to another address
        .http_status_as_error(false)
        .build()
        .into()
}

/// The address was checked to be on this computer; where a redirect points was not.
fn refuse_redirect(status: u16) -> Result<(), String> {
    if (300..400).contains(&status) {
        return Err("The local AI server answered with a redirect, so the request was stopped. Check the address in Settings → AI assistant.".into());
    }
    Ok(())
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

/// Asks Ollama where a model runs, before any text is sent to it. Other local
/// AI servers don't have this address, so an answer that isn't a model's
/// description is not an error. An answer that can't be read in full is.
fn check_runs_here(base: &str, model: &str) -> Result<(), String> {
    const UNKNOWN: &str = "Undercue could not check where this model runs, so none of your text was sent. Try again.";
    let question = json!({ "model": model }).to_string();
    let mut resp = agent(Duration::from_secs(6))
        .post(&format!("{base}/api/show"))
        .header("Content-Type", "application/json")
        .send(question.as_bytes())
        .map_err(|e| match e {
            ureq::Error::Timeout(_) => UNKNOWN.into(),
            e => friendly(base, e),
        })?;
    refuse_redirect(resp.status().as_u16())?;
    let answer = resp.body_mut().read_to_vec().map_err(|_| UNKNOWN)?;
    match serde_json::from_slice::<Value>(&answer) {
        Ok(description) if runs_elsewhere(&description) => Err(REFUSED.into()),
        _ => Ok(()),
    }
}

/// Lists the models available at the local endpoint (OpenAI-compatible /v1/models).
/// Ollama's cloud models are left out.
#[tauri::command]
pub async fn ai_models(endpoint: String) -> Result<Vec<String>, String> {
    let base = local_base(&endpoint)?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut resp = agent(Duration::from_secs(6))
            .get(&format!("{base}/v1/models"))
            .call()
            .map_err(|e| friendly(&base, e))?;
        let status = resp.status().as_u16();
        refuse_redirect(status)?;
        let body: Value = resp.body_mut().read_json().map_err(|e| e.to_string())?;
        if status >= 400 {
            return Err(api_error(&body, status));
        }
        let mut ids: Vec<String> = body
            .get("data")
            .and_then(|d| d.as_array())
            .map(|a| a.iter().filter_map(|m| m.get("id").and_then(|i| i.as_str()).map(String::from)).collect())
            .unwrap_or_default();
        ids.retain(|id| !is_cloud_name(id));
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
    if is_cloud_name(&request.model) {
        return Err(REFUSED.into());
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
        check_runs_here(&base, &request.model)?;
        let started = Instant::now();
        let mut resp = agent(Duration::from_secs(180))
            .post(&format!("{base}/v1/chat/completions"))
            .header("Content-Type", "application/json")
            .send(&bytes[..])
            .map_err(|e| friendly(&base, e))?;
        let status = resp.status().as_u16();
        refuse_redirect(status)?;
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
    use super::{ai_chat, ai_models, local_base, ChatRequest};
    use std::io::{BufRead, BufReader, Read, Write};
    use std::net::TcpListener;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;

    /// A tiny HTTP server on this computer that gives every request the same
    /// reply. Returns its address and how many requests it has had.
    fn server(status: &'static str, headers: String, body: &'static str) -> (String, Arc<AtomicUsize>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://{}", listener.local_addr().unwrap());
        let hits = Arc::new(AtomicUsize::new(0));
        let seen = hits.clone();
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let mut stream = stream.unwrap();
                seen.fetch_add(1, Ordering::SeqCst);
                let mut reader = BufReader::new(stream.try_clone().unwrap());
                let (mut line, mut length) = (String::new(), 0);
                while reader.read_line(&mut line).unwrap_or(0) > 2 {
                    if let Some(v) = line.to_lowercase().strip_prefix("content-length:") {
                        length = v.trim().parse().unwrap();
                    }
                    line.clear();
                }
                let _ = reader.read_exact(&mut vec![0; length]);
                let _ = write!(stream, "HTTP/1.1 {status}\r\n{headers}Content-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
            }
        });
        (address, hits)
    }

    const REPLY: &str = r#"{"data":[{"id":"phi4-mini"}],"choices":[{"message":{"content":"hello"}}]}"#;

    fn chat(endpoint: String) -> ChatRequest {
        serde_json::from_value(serde_json::json!({
            "endpoint": endpoint, "model": "phi4-mini", "temperature": 0.2, "maxTokens": 100,
            "messages": [{ "role": "user", "content": "my private script" }],
        }))
        .unwrap()
    }

    #[test]
    fn a_normal_local_model_still_works() {
        let (address, hits) = server("200 OK", String::new(), REPLY);
        assert_eq!(tauri::async_runtime::block_on(ai_models(address.clone())).unwrap(), ["phi4-mini"]);
        assert_eq!(tauri::async_runtime::block_on(ai_chat(chat(address))).unwrap().content, "hello");
        assert_eq!(hits.load(Ordering::SeqCst), 3, "the model list, where the model runs, and the chat");
    }

    #[test]
    fn a_redirect_is_refused_and_never_followed() {
        for status in ["301 Moved Permanently", "302 Found", "303 See Other", "307 Temporary Redirect", "308 Permanent Redirect"] {
            let (elsewhere, elsewhere_hits) = server("200 OK", String::new(), REPLY);
            let (local, local_hits) = server(status, format!("Location: {elsewhere}/v1/models\r\n"), "");
            let models = tauri::async_runtime::block_on(ai_models(local.clone()));
            let reply = tauri::async_runtime::block_on(ai_chat(chat(local))).map(|r| r.content);
            assert_eq!(elsewhere_hits.load(Ordering::SeqCst), 0, "{status}: the other address was contacted");
            assert_eq!(local_hits.load(Ordering::SeqCst), 2, "{status}");
            assert!(models.unwrap_err().contains("redirect"), "{status}");
            assert!(reply.unwrap_err().contains("redirect"), "{status}");
        }
    }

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
