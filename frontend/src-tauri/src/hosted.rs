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
        Some(json!({"name":id,"label":v["display_name"].as_str().unwrap_or(id)}))
    }).collect()))
}
#[tauri::command]
pub async fn hosted_chat(keys: tauri::State<'_, Keys>, provider:String, model:String, system:String, messages:Vec<Value>) -> Result<String,String> {
    let (path,body)=if provider=="openai" {
        ("responses",json!({"model":model,"instructions":system,"input":messages,"store":false}))
    } else { ("messages",json!({"model":model,"system":system,"messages":messages,"max_tokens":2048})) };
    let v=request(&keys,&provider,path,Some(body)).await?;
    let mut texts=Vec::new();
    let content=if provider=="openai" {
        v["output"].as_array().into_iter().flatten().flat_map(|m| m["content"].as_array().into_iter().flatten()).collect::<Vec<_>>()
    } else { v["content"].as_array().into_iter().flatten().collect() };
    for block in content { if let Some(text)=block["text"].as_str() {texts.push(text);} }
    if texts.is_empty() {Err("Provider returned no text".into())} else {Ok(texts.join("\n"))}
}
