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

#[cfg(windows)]
fn packaged_codex() -> Option<PathBuf> {
    use std::os::windows::process::CommandExt;
    let powershell = PathBuf::from(std::env::var_os("SystemRoot")?)
        .join("System32/WindowsPowerShell/v1.0/powershell.exe");
    let output = std::process::Command::new(powershell)
        .args(["-NoProfile", "-NonInteractive", "-Command", "(Get-AppxPackage -Name OpenAI.Codex | Select-Object -First 1).InstallLocation"])
        .creation_flags(0x08000000).output().ok()?;
    if !output.status.success() { return None; }
    let location = String::from_utf8_lossy(&output.stdout);
    let root = PathBuf::from(location.trim());
    let exe = root.join("app/resources/codex.exe");
    (root.is_absolute() && exe.is_file()).then_some(exe)
}

fn cli_program(agent: &str) -> Result<std::process::Command, String> {
    let name = match agent {
        "codex" => "codex.exe",
        "claude" => "claude.exe",
        _ => return Err("Unknown agent.".into()),
    };
    let path = std::env::var_os("PATH").unwrap_or_default();
    let exe = std::env::split_paths(&path)
        .filter(|dir| dir.is_absolute())
        .map(|dir| dir.join(name))
        .find(|file| file.is_file())
        .or_else(|| {
            #[cfg(windows)]
            if agent == "codex" { return packaged_codex(); }
            None
        })
        .ok_or_else(|| format!("Could not find {name} on PATH. Install the native CLI and restart CourseworkAgent."))?;
    Ok(std::process::Command::new(exe))
}

#[tauri::command(async)]
pub fn cli_signed_in(agent: String) -> Result<bool, String> {
    let mut cmd = cli_program(&agent)?;
    let args = if agent == "codex" { vec!["login", "status"] } else { vec!["auth","status"] };
    #[cfg(windows)]
    { use std::os::windows::process::CommandExt; cmd.creation_flags(0x08000000); }
    cmd.args(args).stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null()).status().map(|s| s.success())
        .map_err(|_| "Could not check the CLI account.".into())
}

#[tauri::command(async)]
pub fn open_agent_cli(root: tauri::State<'_, ConnectionRoot>, agent: String, folder: Option<String>, device_auth: Option<bool>) -> Result<(), String> {
    let mut cmd = cli_program(&agent)?;
    if let Some(folder) = folder {
        let dir = std::fs::canonicalize(folder).map_err(|_| "Prepare a new connection.")?;
        let base = std::fs::canonicalize(&root.0).map_err(|_| "Connection folder unavailable.")?;
        if dir.parent() != Some(base.as_path()) || !dir.file_name().and_then(|s| s.to_str()).is_some_and(|s| s.starts_with("agent-")) {
            return Err("Invalid connection folder.".into());
        }
        cmd.current_dir(&dir);
        if agent == "claude" {
            cmd.args(["--strict-mcp-config", "--mcp-config", "claude.json"]);
        } else {
            let script = dir.join("project-mcp.mjs");
            let args = serde_json::json!([script]);
            cmd.args(["-c", "mcp_servers.courseworkagent.command=\"node\"", "-c", &format!("mcp_servers.courseworkagent.args={args}")]);
        }
    } else if agent == "codex" {
        cmd.arg("login");
        if device_auth.unwrap_or(false) {
            cmd.arg("--device-auth");
        }
    } else {
        cmd.args(["auth","login"]);
    }
    #[cfg(windows)]
    { use std::os::windows::process::CommandExt; cmd.creation_flags(0x00000010); }
    cmd.spawn().map(|_| ()).map_err(|_| "Could not open the agent.".into())
}
