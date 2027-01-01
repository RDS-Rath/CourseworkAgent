use serde::{Deserialize, Serialize};
use std::time::Duration;

const OLLAMA_BASE: &str = "http://127.0.0.1:11434";
const MAGNITUDE_BASE: &str = "http://127.0.0.1:10100/inference/v1";
const CONNECT_TIMEOUT: Duration = Duration::from_secs(3);
const TAGS_TIMEOUT: Duration = Duration::from_secs(5);
const CHAT_TIMEOUT: Duration = Duration::from_secs(180);
const MAX_MODEL_LEN: usize = 128;
const MAX_MESSAGES: usize = 24;
const MAX_MESSAGE_CHARS: usize = 8000;
const MAX_SYSTEM_CHARS: usize = 16000;
const MAX_TOTAL_CHARS: usize = 48000;
const MAX_TAGS_BYTES: usize = 1024 * 1024;
const MAX_CHAT_BYTES: usize = 2 * 1024 * 1024;
const ERR_INCOMPLETE: &str = "The model reached its reply limit. Ask for a shorter file or choose a different model. (code: incomplete-file)";
const MAX_REPLY_CHARS: usize = 32000;

const ERR_UNREACHABLE: &str = "Ollama is not running on this computer. (code: ollama-unreachable)";
const ERR_MAGNITUDE_UNREACHABLE: &str = "Magnitude is not running on this computer. (code: magnitude-unreachable)";
const ERR_TIMEOUT: &str = "The local model took too long to respond. (code: local-timeout)";
const ERR_UNEXPECTED: &str = "The local AI app returned an unexpected response. (code: local-error)";
const ERR_NOT_LOCAL: &str = "That model is not available locally. (code: model-not-local)";
const ERR_INVALID_INPUT: &str = "The chat request was not valid. (code: invalid-input)";
const ERR_EMPTY_REPLY: &str = "The local model returned an empty reply. (code: empty-reply)";

#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Provider {
    Magnitude,
    Ollama,
}

#[derive(Deserialize)]
struct TagsResponse {
    #[serde(default)]
    models: Vec<TagModel>,
}

#[derive(Deserialize)]
struct TagModel {
    #[serde(default)]
    name: String,
    #[serde(default)]
    remote_host: Option<String>,
    #[serde(default)]
    remote_model: Option<String>,
}

#[derive(Deserialize)]
struct MagnitudeModelsResponse {
    #[serde(default)]
    data: Vec<MagnitudeModel>,
}

#[derive(Deserialize)]
struct MagnitudeModel {
    #[serde(default)]
    id: String,
}

#[derive(Serialize)]
pub struct LocalModel {
    pub name: String,
    pub label: String,
}

#[derive(Deserialize, Serialize)]
pub struct ChatMessage {
    role: String,
    content: String,
}

#[derive(Deserialize)]
struct ChatResponse {
    done_reason: Option<String>,
    #[serde(default)]
    message: ChatResponseMessage,
}

#[derive(Default, Deserialize)]
struct ChatResponseMessage {
    #[serde(default)]
    content: String,
}

#[derive(Deserialize)]
struct MagnitudeChatResponse {
    #[serde(default)]
    choices: Vec<MagnitudeChatChoice>,
}

#[derive(Default, Deserialize)]
struct MagnitudeChatChoice {
    finish_reason: Option<String>,
    #[serde(default)]
    message: MagnitudeChatMessage,
}

#[derive(Default, Deserialize)]
struct MagnitudeChatMessage {
    #[serde(default)]
    content: Option<String>,
}

fn unreachable(provider: Provider) -> &'static str {
    match provider {
        Provider::Magnitude => ERR_MAGNITUDE_UNREACHABLE,
        Provider::Ollama => ERR_UNREACHABLE,
    }
}

fn client(provider: Provider) -> Result<reqwest::Client, &'static str> {
    reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(CONNECT_TIMEOUT)
        .build()
        .map_err(|_| unreachable(provider))
}

fn send_error(provider: Provider, err: reqwest::Error) -> &'static str {
    if err.is_timeout() {
        ERR_TIMEOUT
    } else {
        unreachable(provider)
    }
}

fn read_error(err: reqwest::Error) -> &'static str {
    if err.is_timeout() {
        ERR_TIMEOUT
    } else {
        ERR_UNEXPECTED
    }
}

async fn read_body(resp: &mut reqwest::Response, cap: usize) -> Result<Vec<u8>, &'static str> {
    let mut body = Vec::new();
    while let Some(chunk) = resp.chunk().await.map_err(read_error)? {
        if body.len() + chunk.len() > cap {
            return Err(ERR_UNEXPECTED);
        }
        body.extend_from_slice(&chunk);
    }
    Ok(body)
}

fn valid_model_name(name: &str) -> bool {
    let length = name.chars().count();
    (1..=MAX_MODEL_LEN).contains(&length)
        && !name.contains("//")
        && name
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '.' | '_' | ':' | '/' | '-'))
}

fn has_cloud_name(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.contains(":cloud") || lower.contains("-cloud")
}

fn friendly_label(provider: Provider, name: &str) -> String {
    if provider == Provider::Ollama {
        return name.to_string();
    }
    let tail = name.rsplit('/').next().unwrap_or(name);
    let label = if tail.to_ascii_lowercase().ends_with(".gguf") {
        &tail[..tail.len() - ".gguf".len()]
    } else {
        tail
    };
    if label.is_empty() {
        name.to_string()
    } else {
        label.to_string()
    }
}

fn is_local_magnitude(id: &str) -> bool {
    valid_model_name(id) && !has_cloud_name(id) && id.to_ascii_lowercase().ends_with(".gguf")
}

fn empty_or_none(value: &Option<String>) -> bool {
    value.as_deref().map(str::trim).unwrap_or("").is_empty()
}

fn is_local(model: &TagModel) -> bool {
    valid_model_name(&model.name)
        && empty_or_none(&model.remote_host)
        && empty_or_none(&model.remote_model)
        && !has_cloud_name(&model.name)
}

async fn fetch_ollama_models(client: &reqwest::Client) -> Result<Vec<String>, &'static str> {
    let mut resp = client
        .get(format!("{}/api/tags", OLLAMA_BASE))
        .timeout(TAGS_TIMEOUT)
        .send()
        .await
        .map_err(|err| send_error(Provider::Ollama, err))?;
    if !resp.status().is_success() {
        return Err(ERR_UNEXPECTED);
    }
    let body = read_body(&mut resp, MAX_TAGS_BYTES).await?;
    let parsed: TagsResponse = serde_json::from_slice(&body).map_err(|_| ERR_UNEXPECTED)?;
    let mut names: Vec<String> = parsed
        .models
        .into_iter()
        .filter(is_local)
        .map(|model| model.name)
        .collect();
    names.sort();
    names.dedup();
    Ok(names)
}

fn parse_magnitude_models(body: &[u8]) -> Result<Vec<String>, &'static str> {
    let parsed: MagnitudeModelsResponse = serde_json::from_slice(body).map_err(|_| ERR_UNEXPECTED)?;
    let mut names: Vec<String> = parsed
        .data
        .into_iter()
        .map(|model| model.id)
        .filter(|id| is_local_magnitude(id))
        .collect();
    names.sort();
    names.dedup();
    Ok(names)
}

async fn fetch_magnitude_models(client: &reqwest::Client) -> Result<Vec<String>, &'static str> {
    let mut resp = client
        .get(format!("{}/models", MAGNITUDE_BASE))
        .timeout(TAGS_TIMEOUT)
        .send()
        .await
        .map_err(|err| send_error(Provider::Magnitude, err))?;
    if !resp.status().is_success() {
        return Err(ERR_UNEXPECTED);
    }
    let body = read_body(&mut resp, MAX_TAGS_BYTES).await?;
    parse_magnitude_models(&body)
}

async fn fetch_models(provider: Provider, client: &reqwest::Client) -> Result<Vec<String>, &'static str> {
    match provider {
        Provider::Magnitude => fetch_magnitude_models(client).await,
        Provider::Ollama => fetch_ollama_models(client).await,
    }
}

#[tauri::command]
pub async fn list_local_models(provider: Provider) -> Result<Vec<LocalModel>, String> {
    let client = client(provider).map_err(str::to_string)?;
    let names = fetch_models(provider, &client).await.map_err(str::to_string)?;
    Ok(names
        .into_iter()
        .map(|name| {
            let label = friendly_label(provider, &name);
            LocalModel { name, label }
        })
        .collect())
}

fn validate_chat(model: &str, system: &str, messages: &[ChatMessage]) -> Result<(), &'static str> {
    if !valid_model_name(model) || has_cloud_name(model) {
        return Err(ERR_INVALID_INPUT);
    }
    if system.chars().count() > MAX_SYSTEM_CHARS {
        return Err(ERR_INVALID_INPUT);
    }
    if messages.is_empty() || messages.len() > MAX_MESSAGES {
        return Err(ERR_INVALID_INPUT);
    }
    if messages.iter().any(|message| message.role != "user" && message.role != "assistant") {
        return Err(ERR_INVALID_INPUT);
    }
    if messages
        .iter()
        .any(|message| message.content.trim().is_empty() || message.content.chars().count() > MAX_MESSAGE_CHARS)
    {
        return Err(ERR_INVALID_INPUT);
    }
    if messages.last().map(|message| message.role.as_str()) != Some("user") {
        return Err(ERR_INVALID_INPUT);
    }
    let total = system.chars().count()
        + messages
            .iter()
            .map(|message| message.content.chars().count())
            .sum::<usize>();
    if total > MAX_TOTAL_CHARS {
        return Err(ERR_INVALID_INPUT);
    }
    Ok(())
}

fn truncate_chars(text: &str, max: usize) -> String {
    text.chars().take(max).collect()
}

fn magnitude_reply(body: &[u8], require_complete: bool) -> Result<String, &'static str> {
    let parsed: MagnitudeChatResponse = serde_json::from_slice(body).map_err(|_| ERR_UNEXPECTED)?;
    if require_complete && parsed.choices.first().and_then(|c| c.finish_reason.as_deref()) == Some("length") {
        return Err(ERR_INCOMPLETE);
    }
    let reply = parsed
        .choices
        .first()
        .and_then(|choice| choice.message.content.as_deref())
        .unwrap_or("")
        .trim();
    if reply.is_empty() {
        return Err(ERR_EMPTY_REPLY);
    }
    Ok(reply.to_string())
}

#[tauri::command]
pub async fn local_chat(
    provider: Provider,
    model: String,
    system: String,
    messages: Vec<ChatMessage>,
    require_complete: Option<bool>,
) -> Result<String, String> {
    validate_chat(&model, &system, &messages).map_err(str::to_string)?;
    if provider == Provider::Magnitude && !is_local_magnitude(&model) {
        return Err(ERR_INVALID_INPUT.to_string());
    }
    let client = client(provider).map_err(str::to_string)?;
    let local_models = fetch_models(provider, &client).await.map_err(str::to_string)?;
    if !local_models.iter().any(|local| local == &model) {
        return Err(ERR_NOT_LOCAL.to_string());
    }

    let mut outgoing = Vec::with_capacity(messages.len() + 1);
    if !system.trim().is_empty() {
        outgoing.push(ChatMessage {
            role: "system".to_string(),
            content: system,
        });
    }
    outgoing.extend(messages);
    let (url, request) = match provider {
        Provider::Magnitude => (
            format!("{}/chat/completions", MAGNITUDE_BASE),
            serde_json::json!({
                "model": model,
                "messages": outgoing,
                "stream": false,
                "temperature": 0.1,
                "max_tokens": if require_complete == Some(true) { 3000 } else { 1000 },
                "chat_template_kwargs": {"enable_thinking": false},
            }),
        ),
        Provider::Ollama => (
            format!("{}/api/chat", OLLAMA_BASE),
            serde_json::json!({
                "model": model,
                "stream": false,
                "messages": outgoing,
            }),
        ),
    };

    let mut resp = client
        .post(url)
        .timeout(CHAT_TIMEOUT)
        .json(&request)
        .send()
        .await
        .map_err(|err| send_error(provider, err))?;
    if !resp.status().is_success() {
        return Err(ERR_UNEXPECTED.to_string());
    }
    let body = read_body(&mut resp, MAX_CHAT_BYTES)
        .await
        .map_err(str::to_string)?;
    let reply = match provider {
        Provider::Magnitude => magnitude_reply(&body, require_complete.unwrap_or(false)).map_err(str::to_string)?,
        Provider::Ollama => {
            let parsed: ChatResponse = serde_json::from_slice(&body).map_err(|_| ERR_UNEXPECTED.to_string())?;
            if require_complete == Some(true) && parsed.done_reason.as_deref() == Some("length") {
                return Err(ERR_INCOMPLETE.into());
            }
            parsed.message.content.trim().to_string()
        }
    };
    if reply.is_empty() {
        return Err(ERR_EMPTY_REPLY.to_string());
    }
    if require_complete == Some(true) && reply.chars().count() > MAX_REPLY_CHARS { return Err(ERR_INCOMPLETE.into()); }
    Ok(truncate_chars(&reply, MAX_REPLY_CHARS))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn message(role: &str, content: &str) -> ChatMessage {
        ChatMessage {
            role: role.to_string(),
            content: content.to_string(),
        }
    }

    fn tag(name: &str, remote_host: Option<&str>, remote_model: Option<&str>) -> TagModel {
        TagModel {
            name: name.to_string(),
            remote_host: remote_host.map(|value| value.to_string()),
            remote_model: remote_model.map(|value| value.to_string()),
        }
    }

    #[test]
    fn model_name_validation() {
        assert!(valid_model_name("llama3.2:3b"));
        assert!(!valid_model_name(""));
        assert!(!valid_model_name("a b"));
        assert!(!valid_model_name("http://x?y"));
        assert!(!valid_model_name("http://x"));
        assert!(!valid_model_name(&"a".repeat(MAX_MODEL_LEN + 1)));
    }

    #[test]
    fn local_filter_rejects_remote_and_cloud_models() {
        assert!(is_local(&tag("llama3.2:3b", None, None)));
        assert!(!is_local(&tag("llama3.2:3b", Some("example.invalid"), None)));
        assert!(!is_local(&tag("llama3.2:3b", None, Some("remote-model"))));
        assert!(!is_local(&tag("gpt-oss:120b-cloud", None, None)));
    }

    #[test]
    fn chat_validation_rejects_invalid_requests() {
        assert_eq!(validate_chat("llama3.2:3b", "", &[]), Err(ERR_INVALID_INPUT));
        assert_eq!(
            validate_chat("llama3.2:3b", "", &[message("system", "Hello")]),
            Err(ERR_INVALID_INPUT)
        );
        assert_eq!(
            validate_chat("llama3.2:3b", "", &[message("assistant", "Hello")]),
            Err(ERR_INVALID_INPUT)
        );
        let too_many: Vec<ChatMessage> = (0..=MAX_MESSAGES).map(|_| message("user", "Hello")).collect();
        assert_eq!(validate_chat("llama3.2:3b", "", &too_many), Err(ERR_INVALID_INPUT));
        let oversize = message("user", &"a".repeat(MAX_MESSAGE_CHARS + 1));
        assert_eq!(validate_chat("llama3.2:3b", "", &[oversize]), Err(ERR_INVALID_INPUT));
    }

    #[test]
    fn chat_validation_accepts_normal_request() {
        let messages = [message("user", "Hello"), message("assistant", "Hi"), message("user", "Help me revise")];
        assert!(validate_chat("llama3.2:3b", "You are local", &messages).is_ok());
    }

    #[test]
    fn magnitude_local_filter_requires_on_disk_gguf() {
        assert!(is_local_magnitude("hf:unsloth/Qwen3.5-2B-GGUF/Qwen3.5-2B-Q4_K_M.gguf"));
        assert!(!is_local_magnitude("gpt-4o"));
        assert!(!is_local_magnitude("hf:x/y-cloud.gguf"));
    }

    #[test]
    fn friendly_labels_match_provider() {
        assert_eq!(
            friendly_label(Provider::Magnitude, "hf:unsloth/Qwen3.5-2B-GGUF/Qwen3.5-2B-Q4_K_M.gguf"),
            "Qwen3.5-2B-Q4_K_M"
        );
        assert_eq!(friendly_label(Provider::Ollama, "llama3.2:3b"), "llama3.2:3b");
    }

    #[test]
    fn provider_deserializes_supported_names() {
        assert_eq!(serde_json::from_str::<Provider>("\"magnitude\"").unwrap(), Provider::Magnitude);
        assert_eq!(serde_json::from_str::<Provider>("\"ollama\"").unwrap(), Provider::Ollama);
        assert!(serde_json::from_str::<Provider>("\"openai\"").is_err());
    }

    #[test]
    fn magnitude_model_parsing_keeps_only_local_gguf_ids() {
        let body = br#"{"data":[{"id":"hf:unsloth/Qwen3.5-2B-GGUF/Qwen3.5-2B-Q4_K_M.gguf"},{"id":"gpt-4o"}]}"#;
        assert_eq!(
            parse_magnitude_models(body).unwrap(),
            vec!["hf:unsloth/Qwen3.5-2B-GGUF/Qwen3.5-2B-Q4_K_M.gguf".to_string()]
        );
    }

    #[test]
    fn refuses_a_length_limited_file() {
        assert_eq!(magnitude_reply(br#"{"choices":[{"finish_reason":"length","message":{"content":"unfinished"}}]}"#, true), Err(ERR_INCOMPLETE));
    }

    #[test]
    fn magnitude_reply_is_trimmed() {
        assert_eq!(magnitude_reply(br#"{"choices":[{"message":{"content":" hi "}}]}"#, false).unwrap(), "hi");
    }
}
