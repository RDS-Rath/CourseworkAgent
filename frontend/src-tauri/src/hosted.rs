use crate::credentials::Vault;
use serde_json::{json, Value};
use std::{collections::HashMap, sync::Mutex, time::Duration};

const NO_KEY: &str = "Enter an API key in Settings.";
const NO_MODELS: &str = "Provider returned no supported models";

/// Keys typed for this session only. Remembered keys stay in the vault.
#[derive(Default)]
pub struct Keys(Mutex<HashMap<String,String>>);

fn endpoint(provider: &str) -> Result<&'static str,String> {
    match provider {
        "openai" => Ok("https://api.openai.com/v1"),
        "anthropic" => Ok("https://api.anthropic.com/v1"),
        _ => Err("Unknown hosted provider".into()),
    }
}

fn key_name(provider: &str) -> String { format!("provider-{provider}") }
fn key_context(provider: &str) -> String { format!("provider\0{provider}") }

/// A key typed for this session takes priority over a remembered one.
fn current_key(keys: &Keys, vault: &Vault, provider: &str) -> Result<String,String> {
    endpoint(provider)?;
    if let Some(key) = keys.0.lock().map_err(|_| "Key store unavailable")?.get(provider).cloned() { return Ok(key); }
    vault.load(&key_name(provider), &key_context(provider))?.ok_or_else(|| NO_KEY.into())
}

/// Stores a key that has already been checked with the provider.
fn keep_key(keys: &Keys, vault: &Vault, provider: &str, key: &str, remember: bool) -> Result<(),String> {
    let mut store = keys.0.lock().map_err(|_| "Key store unavailable")?;
    if remember {
        vault.save(&key_name(provider), &key_context(provider), key)?;
        store.remove(provider);
    } else {
        store.insert(provider.to_owned(), key.to_owned());
    }
    Ok(())
}

fn key_status(keys: &Keys, vault: &Vault, provider: &str) -> Result<&'static str,String> {
    endpoint(provider)?;
    if keys.0.lock().map_err(|_| "Key store unavailable")?.contains_key(provider) { return Ok("session"); }
    Ok(match vault.load(&key_name(provider), &key_context(provider)) {
        Ok(Some(_)) => "saved",
        Ok(None) => "none",
        Err(_) => "unreadable",
    })
}

async fn request(key: &str, provider: &str, path: &str, body: Option<Value>) -> Result<Value,String> {
    let base = endpoint(provider)?;
    let client = reqwest::Client::builder().timeout(Duration::from_secs(120)).redirect(reqwest::redirect::Policy::none()).build().map_err(|_| "Provider unavailable")?;
    let url = format!("{base}/{path}");
    let req = match body { Some(v) => client.post(url).json(&v), None => client.get(url) };
    let req = if provider=="openai" { req.bearer_auth(key) } else { req.header("x-api-key",key).header("anthropic-version","2023-06-01") };
    let res = req.send().await.map_err(|_| "Provider connection failed")?;
    if !res.status().is_success() { return Err(format!("Provider returned HTTP {}",res.status().as_u16())); }
    res.json().await.map_err(|_| "Invalid provider response".into())
}

fn supported_models(provider: &str, response: &Value) -> Result<Vec<Value>,String> {
    let rows=response["data"].as_array().ok_or("Missing model list")?;
    Ok(rows.iter().filter_map(|v| {
        let id=v["id"].as_str()?;
        if provider=="openai" && !["gpt-","chatgpt-","o1","o3","o4"].iter().any(|prefix| id.starts_with(prefix)) { return None; }
        if ["audio","realtime","transcribe","tts","image","instruct"].iter().any(|part| id.contains(part)) { return None; }
        Some(json!({"name":id,"label":v["display_name"].as_str().unwrap_or(id)}))
    }).collect())
}

async fn list_models(key: &str, provider: &str) -> Result<Vec<Value>,String> {
    supported_models(provider, &request(key,provider,"models",None).await?)
}

/// Checks a new key with the provider, then keeps it. A rejected key is never
/// stored and does not replace a working one.
#[tauri::command]
pub async fn connect_provider(keys: tauri::State<'_, Keys>, vault: tauri::State<'_, Vault>, provider: String, key: String, remember: bool) -> Result<Vec<Value>,String> {
    let key=key.trim();
    if key.is_empty() { return Err(NO_KEY.into()); }
    let models=list_models(key,&provider).await?;
    if models.is_empty() { return Err(NO_MODELS.into()); }
    keep_key(&keys,&vault,&provider,key,remember)?;
    Ok(models)
}

#[tauri::command]
pub fn forget_provider_key(keys: tauri::State<Keys>, vault: tauri::State<Vault>, provider: String) -> Result<(),String> {
    endpoint(&provider)?;
    keys.0.lock().map_err(|_| "Key store unavailable")?.remove(&provider);
    vault.forget(&key_name(&provider))
}

#[tauri::command]
pub fn provider_key_status(keys: tauri::State<Keys>, vault: tauri::State<Vault>, provider: String) -> Result<&'static str,String> {
    key_status(&keys,&vault,&provider)
}

#[tauri::command]
pub async fn hosted_models(keys: tauri::State<'_, Keys>, vault: tauri::State<'_, Vault>, provider: String) -> Result<Vec<Value>,String> {
    let key=current_key(&keys,&vault,&provider)?;
    list_models(&key,&provider).await
}

#[tauri::command]
pub async fn hosted_chat(keys: tauri::State<'_, Keys>, vault: tauri::State<'_, Vault>, provider:String, model:String, system:String, messages:Vec<Value>) -> Result<String,String> {
    validate_chat(&provider, &model, &system, &messages)?;
    let (path,body)=if provider=="openai" {
        ("responses",json!({"model":model,"instructions":system,"input":messages,"store":false}))
    } else { ("messages",json!({"model":model,"system":system,"messages":messages,"max_tokens":2048})) };
    let key=current_key(&keys,&vault,&provider)?;
    let v=request(&key,&provider,path,Some(body)).await?;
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
    #[test]
    fn offers_only_supported_chat_models() {
        let list=json!({"data":[{"id":"gpt-test"},{"id":"gpt-test-audio"},{"id":"gpt-test-instruct"},{"id":"text-embedding-test"}]});
        let models=supported_models("openai",&list).unwrap();
        assert_eq!(models.len(),1);
        assert_eq!(models[0]["name"],"gpt-test");
        assert!(supported_models("openai",&json!({})).is_err());
    }
    #[cfg(windows)]
    #[test]
    fn keys_are_separate_restored_and_forgotten() {
        let dir=crate::paths::test_support::TestDir::new("provider-keys");
        let vault=Vault::new(dir.path());
        let keys=Keys::default();
        assert_eq!(key_status(&keys,&vault,"openai").unwrap(),"none");
        keep_key(&keys,&vault,"openai","synthetic-openai",true).unwrap();
        assert_eq!(key_status(&keys,&vault,"anthropic").unwrap(),"none");
        assert!(current_key(&keys,&vault,"anthropic").is_err());
        // A new Keys value stands in for an app restart.
        let restarted=Keys::default();
        assert_eq!(key_status(&restarted,&vault,"openai").unwrap(),"saved");
        assert_eq!(current_key(&restarted,&vault,"openai").unwrap(),"synthetic-openai");
        keep_key(&restarted,&vault,"openai","synthetic-session",false).unwrap();
        assert_eq!(current_key(&restarted,&vault,"openai").unwrap(),"synthetic-session");
        assert_eq!(current_key(&Keys::default(),&vault,"openai").unwrap(),"synthetic-openai");
        vault.forget(&key_name("openai")).unwrap();
        assert!(current_key(&Keys::default(),&vault,"openai").is_err());
    }
}
