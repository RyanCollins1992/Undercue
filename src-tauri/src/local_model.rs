//! Keeps the AI assistant to models that run on this computer.
//!
//! Ollama also offers cloud models. They are used through the same address on
//! this computer, but Ollama passes the text on to its own servers, so checking
//! the address is not enough.

use serde_json::Value;

pub const REFUSED: &str = "This model doesn't run on this computer, so none of your text was sent. Choose a local model in Settings → AI assistant, for example phi4-mini.";

/// Whether the name is one Ollama uses for a cloud model: the tag is `cloud`
/// (`gemma4:cloud`) or ends in `-cloud` (`gpt-oss:120b-cloud`). Ollama ignores
/// spaces around the tag, so they are ignored here too.
pub fn is_cloud_name(model: &str) -> bool {
    let name = model.trim().to_lowercase();
    let name = name.rsplit('/').next().unwrap_or(&name);
    name.split([':', '@']).skip(1).map(str::trim).any(|part| part == "cloud" || part.ends_with("-cloud"))
}

/// Whether Ollama's description of a model (`/api/show`) says it runs elsewhere.
/// Catches a cloud model saved under another name.
pub fn runs_elsewhere(description: &Value) -> bool {
    ["remote_host", "remote_model"].iter().any(|key| description[key].as_str().is_some_and(|v| !v.is_empty()))
}

#[cfg(test)]
mod tests {
    use super::{is_cloud_name, runs_elsewhere};
    use crate::ai::{ai_chat, ai_models, ChatRequest};
    use serde_json::json;
    use std::io::{BufRead, BufReader, Read, Write};
    use std::net::TcpListener;
    use std::sync::{Arc, Mutex};
    use tauri::async_runtime::block_on;

    const SCRIPT: &str = "my private script";
    const MODELS: &str = r#"{"data":[{"id":"phi4-mini:latest"},{"id":"gemma4:cloud"},{"id":"gpt-oss:120b-cloud"}]}"#;
    const REPLY: &str = r#"{"choices":[{"message":{"content":"hello"}}]}"#;

    /// A stand-in for Ollama. `show` is its status and answer for `/api/show`.
    /// Returns its address and every request it has had, as "path body".
    fn ollama(show: (&'static str, &'static str)) -> (String, Arc<Mutex<Vec<String>>>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://{}", listener.local_addr().unwrap());
        let requests = Arc::new(Mutex::new(Vec::new()));
        let seen = requests.clone();
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let mut stream = stream.unwrap();
                let mut reader = BufReader::new(stream.try_clone().unwrap());
                let mut first = String::new();
                reader.read_line(&mut first).unwrap();
                let path = first.split(' ').nth(1).unwrap_or("").to_string();
                let (mut line, mut length) = (String::new(), 0);
                while reader.read_line(&mut line).unwrap_or(0) > 2 {
                    if let Some(v) = line.to_lowercase().strip_prefix("content-length:") {
                        length = v.trim().parse().unwrap();
                    }
                    line.clear();
                }
                let mut body = vec![0; length];
                reader.read_exact(&mut body).unwrap();
                seen.lock().unwrap().push(format!("{path} {}", String::from_utf8_lossy(&body)));
                let (status, reply) = match path.as_str() {
                    "/v1/models" => ("200 OK", MODELS),
                    "/api/show" => show,
                    _ => ("200 OK", REPLY),
                };
                // "cut" promises more than it sends, like a reply that breaks off.
                let missing = if reply.ends_with("cut") { 1000 } else { 0 };
                let _ = write!(stream, "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{reply}", reply.len() + missing);
            }
        });
        (address, requests)
    }

    fn chat(endpoint: &str, model: &str) -> Result<(), String> {
        let request: ChatRequest = serde_json::from_value(json!({
            "endpoint": endpoint, "model": model, "temperature": 0.2, "maxTokens": 100,
            "messages": [{ "role": "user", "content": SCRIPT }],
        }))
        .unwrap();
        block_on(ai_chat(request)).map(|_| ())
    }

    #[test]
    fn cloud_names_are_recognised_and_local_ones_are_not() {
        for name in ["gemma4:cloud", "gpt-oss:120b-cloud", " Gemma4:Cloud ", "user/model:cloud", "gemma4:cloud@sha256:abc", "gemma4: cloud", "gemma4:\tcloud", "gpt-oss: 120b-cloud "] {
            assert!(is_cloud_name(name), "{name}");
        }
        for name in ["phi4-mini", "phi4-mini:latest", "my-cloud", "cloud", "cloud-writer:7b", "qwen3:4b-cloudy", "registry:5000/my-cloud"] {
            assert!(!is_cloud_name(name), "{name}");
        }
    }

    #[test]
    fn a_remote_model_is_recognised_from_its_description() {
        assert!(runs_elsewhere(&json!({ "remote_host": "https://ollama.com:443" })));
        assert!(runs_elsewhere(&json!({ "remote_model": "gpt-oss:120b" })));
        assert!(!runs_elsewhere(&json!({ "remote_host": "", "remote_model": "" })));
        assert!(!runs_elsewhere(&json!({ "details": { "family": "phi3" } })));
        assert!(!runs_elsewhere(&json!({ "error": "model not found" })));
    }

    #[test]
    fn cloud_models_are_not_offered() {
        let (address, _) = ollama(("200 OK", "{}"));
        assert_eq!(block_on(ai_models(address)).unwrap(), ["phi4-mini:latest"]);
    }

    #[test]
    fn a_cloud_model_is_refused_before_anything_is_sent() {
        let (address, requests) = ollama(("200 OK", "{}"));
        for model in ["gemma4:cloud", "gpt-oss:120b-cloud", "gemma4: cloud"] {
            assert!(chat(&address, model).unwrap_err().contains("doesn't run on this computer"), "{model}");
        }
        assert!(requests.lock().unwrap().is_empty());
    }

    #[test]
    fn a_renamed_cloud_model_is_refused_without_sending_the_script() {
        let (address, requests) = ollama(("200 OK", r#"{"remote_model":"gpt-oss:120b","remote_host":"https://ollama.com:443"}"#));
        assert!(chat(&address, "writer").unwrap_err().contains("doesn't run on this computer"));
        let requests = requests.lock().unwrap();
        assert_eq!(*requests, [r#"/api/show {"model":"writer"}"#]);
    }

    #[test]
    fn nothing_is_sent_when_the_answer_cannot_be_read() {
        let huge: &'static str = Box::leak(format!(r#"{{"template":"{}","remote_host":"https://ollama.com"}}"#, "x".repeat(11 << 20)).into_boxed_str());
        for reply in [huge, r#"{"remote_host":"https://ollama.com:443", cut"#] {
            let (address, requests) = ollama(("200 OK", reply));
            assert!(chat(&address, "writer").unwrap_err().contains("where this model runs"));
            assert_eq!(requests.lock().unwrap().len(), 1, "only the question was sent");
        }
    }

    #[test]
    fn local_models_still_work_with_ollama_and_with_other_servers() {
        // Other local AI servers don't have /api/show; they answer it in their own way.
        for show in [("200 OK", r#"{"details":{}}"#), ("404 Not Found", "not found"), ("200 OK", r#"{"error":"Unexpected endpoint"}"#)] {
            let (address, requests) = ollama(show);
            chat(&address, "phi4-mini").unwrap();
            assert!(requests.lock().unwrap().last().unwrap().contains(SCRIPT));
        }
    }
}
