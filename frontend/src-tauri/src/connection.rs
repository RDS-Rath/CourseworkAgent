use serde::{Deserialize, Serialize};
use std::{fs, path::PathBuf, time::{SystemTime, UNIX_EPOCH}};

pub struct ConnectionRoot(pub PathBuf);

#[derive(Deserialize, Serialize)]
pub struct Source {
    id: u64,
    filename: String,
    text: String,
}

#[tauri::command(async)]
pub fn export_agent_connection(root: tauri::State<'_, ConnectionRoot>, project: u64, sources: Vec<Source>) -> Result<String, String> {
    if sources.is_empty() { return Err("Add a readable source first.".into()); }
    let stamp = SystemTime::now().duration_since(UNIX_EPOCH).map_err(|_| "Clock unavailable.")?.as_nanos();
    let dir = root.0.join(format!("agent-{project}-{stamp}"));
    fs::create_dir(&dir).map_err(|_| "Could not create the connection folder.")?;
    let snapshot = serde_json::json!({ "project": project, "sources": sources });
    let script = dir.join("project-mcp.mjs");
    let config = serde_json::json!({"mcpServers":{"courseworkagent":{"command":"node","args":[script]}}});
    let write = || -> std::io::Result<()> {
        fs::write(dir.join("sources.json"), serde_json::to_vec(&snapshot)?)?;
        fs::write(script, include_str!("project-mcp.mjs"))?;
        fs::write(dir.join("claude.json"), serde_json::to_vec(&config)?)
    };
    write().map_err(|_| "Could not finish writing the connection folder.")?;
    Ok(dir.to_string_lossy().into_owned())
}
