use serde_json::{json, Value};
use std::{collections::HashMap, sync::Mutex, time::Duration};

#[derive(Default)]
pub struct Keys(Mutex<HashMap<String,String>>);

fn endpoint(provider: &str) -> Result<&'static str,String> {
    match provider {
        "openai" => Ok("https://api.openai.com/v1"),
        "anthropic" => Ok("https://api.anthropic.com/v1"),
        _ => Err("Unknown hosted provider".into()),
    }
}
#[tauri::command]
pub fn set_provider_key(keys: tauri::State<Keys>, provider: String, key: String) -> Result<(),String> {
    endpoint(&provider)?;
    let mut store = keys.0.lock().map_err(|_| "Key store unavailable")?;
    if key.trim().is_empty() { store.remove(&provider); }
    else { store.insert(provider,key.trim().to_owned()); }
    Ok(())
}
async fn request(keys: &Keys, provider: &str, path: &str, body: Option<Value>) -> Result<Value,String> {
    let base = endpoint(provider)?;
    let key = keys.0.lock().map_err(|_| "Key store unavailable")?.get(provider).cloned().ok_or("Enter an API key in Settings for this session.")?;
    let client = reqwest::Client::builder().timeout(Duration::from_secs(120)).redirect(reqwest::redirect::Policy::none()).build().map_err(|_| "Provider unavailable")?;
    let url = format!("{base}/{path}");
    let req = match body { Some(v) => client.post(url).json(&v), None => client.get(url) };
    let req = if provider=="openai" { req.bearer_auth(key) } else { req.header("x-api-key",key).header("anthropic-version","2023-06-01") };
    let res = req.send().await.map_err(|_| "Provider connection failed")?;
    if !res.status().is_success() { return Err(format!("Provider returned HTTP {}",res.status().as_u16())); }
    res.json().await.map_err(|_| "Invalid provider response".into())
}
#[tauri::command]
pub async fn hosted_models(keys: tauri::State<'_, Keys>, provider: String) -> Result<Value,String> {
    let response=request(&keys,&provider,"models",None).await?;
    let rows=response["data"].as_array().ok_or("Missing model list")?;
    Ok(Value::Array(rows.iter().filter_map(|v| {
        let id=v["id"].as_str()?;
        if provider=="openai" && !id.starts_with("gpt-") && !id.starts_with("chatgpt-") && !id.starts_with("o1") && !id.starts_with("o3") && !id.starts_with("o4") { return None; }
        if id.contains("audio") || id.contains("realtime") || id.contains("transcribe") || id.contains("tts") || id.contains("image") { return None; }
        Some(json!({"name":id,"label":v["display_name"].as_str().unwrap_or(id)}))
    }).collect()))
}
#[tauri::command]
pub async fn hosted_chat(keys: tauri::State<'_, Keys>, provider:String, model:String, system:String, messages:Vec<Value>) -> Result<String,String> {
    validate_chat(&provider, &model, &system, &messages)?;
    let (path,body)=if provider=="openai" {
        ("responses",json!({"model":model,"instructions":system,"input":messages,"store":false}))
    } else { ("messages",json!({"model":model,"system":system,"messages":messages,"max_tokens":2048})) };
    let v=request(&keys,&provider,path,Some(body)).await?;
    extract_text(&provider, &v)
}

fn extract_text(provider: &str, v: &Value) -> Result<String,String> {
    let mut texts=Vec::new();
    let content=if provider=="openai" {
        v["output"].as_array().into_iter().flatten().flat_map(|m| m["content"].as_array().into_iter().flatten()).collect::<Vec<_>>()
    } else { v["content"].as_array().into_iter().flatten().collect() };
    for block in content { if let Some(text)=block["text"].as_str() {texts.push(text);} }
    if texts.is_empty() {Err("Provider returned no text".into())} else {Ok(texts.join("\n"))}
}

fn validate_chat(provider: &str, model: &str, system: &str, messages: &[Value]) -> Result<(),String> {
    endpoint(provider)?;
    if model.trim().is_empty() || model.len()>200 || system.len()>64000 ||
        messages.is_empty() || messages.len()>24 {
        return Err("Invalid provider request".into());
    }
    for message in messages {
        if !matches!(message["role"].as_str(), Some("user" | "assistant")) ||
            !message["content"].as_str().is_some_and(|s| s.len()<=32000) {
            return Err("Invalid provider request".into());
        }
    }
    Ok(())
}

#[tauri::command]
pub fn provider_key_present(keys: tauri::State<Keys>, provider: String) -> Result<bool,String> {
    endpoint(&provider)?;
    Ok(keys.0.lock().map_err(|_| "Key store unavailable")?.contains_key(&provider))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn parses_provider_responses_and_rejects_empty_output() {
        let openai=json!({"output":[{"type":"reasoning"},{"content":[{"type":"output_text","text":"Floor plan"}]}]});
        let claude=json!({"content":[{"type":"thinking","thinking":"private"},{"type":"text","text":"Rationale"}]});
        assert_eq!(extract_text("openai",&openai).unwrap(),"Floor plan");
        assert_eq!(extract_text("anthropic",&claude).unwrap(),"Rationale");
        assert!(extract_text("openai",&json!({"output":[]})).is_err());
    }
    #[test]
    fn rejects_unknown_providers_and_invalid_messages() {
        assert!(endpoint("external").is_err());
        assert!(validate_chat("openai","m","",&[json!({"role":"system","content":"x"})]).is_err());
        assert!(validate_chat("anthropic","m","",&[json!({"role":"user","content":"hello"})]).is_ok());
        assert!(validate_chat("openai","","",&[json!({"role":"user","content":"x"})]).is_err());
    }
}