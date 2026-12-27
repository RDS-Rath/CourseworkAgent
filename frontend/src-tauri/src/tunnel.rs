use crate::connection::{export_snapshot, ConnectionRoot, Source};
use std::{fs, path::{Path, PathBuf}, process::{Child, Command, Stdio}, sync::Mutex, time::Duration};
use tauri::State;

struct Running { child: Child, snapshot: PathBuf, project: u64 }
#[derive(Default)]
pub struct Tunnel(Mutex<Option<Running>>);

impl Tunnel {
    pub fn stop(&self) {
        if let Ok(mut run) = self.0.lock() {
            if let Some(mut active) = run.take() {
                let _ = active.child.kill();
                let _ = active.child.wait();
            }
        }
    }
}

fn valid_id(id: &str) -> bool {
    id.strip_prefix("tunnel_").is_some_and(|s| s.len() == 32 && s.bytes().all(|b| b.is_ascii_hexdigit()))
}

// Project settings live beside the database. ConnectionRoot is the temp folder.
pub struct SettingsRoot(pub PathBuf);

fn settings_file(root: &Path, project: u64) -> PathBuf {
    root.join(format!("project-{project}-tunnel.txt"))
}

fn read_id(root: &Path, project: u64) -> String {
    fs::read_to_string(settings_file(root, project)).ok().map(|s| s.trim().to_owned()).filter(|s| valid_id(s)).unwrap_or_default()
}

fn write_id(root: &Path, project: u64, id: &str) -> Result<(),String> {
    let id = id.trim();
    if !valid_id(id) {return Err("Enter a valid OpenAI tunnel ID.".into());}
    let file = settings_file(root, project);
    let next = file.with_extension("tmp");
    fs::write(&next,id).and_then(|()| fs::rename(&next,&file)).map_err(|_|"Could not save this project setting.".into())
}

#[tauri::command]
pub fn saved_tunnel_id(root: State<'_, SettingsRoot>, project:u64) -> String {
    read_id(&root.0,project)
}

#[tauri::command]
pub fn save_project_tunnel(root:State<'_,SettingsRoot>, project:u64, id:String) -> Result<(),String> {
    write_id(&root.0,project,&id)
}

fn tools_dir() -> Result<PathBuf,String> {
    std::env::current_exe().ok().and_then(|p| p.parent().map(|p| p.join("tunnel-tools"))).ok_or("Could not locate the tunnel tools.".into())
}

fn quoted_path(path: &Path) -> String {
    format!("\"{}\"",path.to_string_lossy().replace('\\',"/"))
}

#[tauri::command(async)]
pub fn connect_tunnel(root: State<'_,ConnectionRoot>, settings: State<'_,SettingsRoot>, tunnel: State<'_,Tunnel>, project:u64, sources: Vec<Source>, id:String, key:String) -> Result<(),String> {
    let id=id.trim();
    if !valid_id(id) {return Err("Enter the tunnel ID from OpenAI.".into());}
    if key.trim().is_empty() {return Err("Enter your tunnel runtime key.".into());}
    let tools=tools_dir()?;
    let client=tools.join("tunnel-client.exe");
    let node=tools.join("node.exe");
    if !client.is_file() || !node.is_file() {return Err("This build is missing its tunnel tools.".into());}
    let mut run=tunnel.0.lock().map_err(|_|"Connection unavailable.")?;
    if run.is_some() {return Err("Disconnect the current project before connecting another.".into());}
    let snapshot=PathBuf::from(export_snapshot(&root,project,sources)?);
    let command=format!("{} {}",quoted_path(&node),quoted_path(&snapshot.join("project-mcp.mjs")));
    let profile=serde_json::json!({"config_version":1,"control_plane":{"base_url":"https://api.openai.com","tunnel_id":id,"api_key":"env:CONTROL_PLANE_API_KEY"},"health":{"listen_addr":"127.0.0.1:0","url_file":snapshot.join("health-url")},"admin_ui":{"open_browser":false},"mcp":{"commands":[{"channel":"main","command":command}]}});
    fs::write(snapshot.join("pantheon.yaml"),profile.to_string()).map_err(|_|"Could not prepare the tunnel profile.")?;
    write_id(&settings.0,project,id)?;
    let mut cmd=Command::new(client);
    cmd.current_dir(&tools).args(["run","--profile","pantheon","--profile-dir"]).arg(&snapshot)
        .env("CONTROL_PLANE_API_KEY",key.trim()).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    #[cfg(windows)]
    {use std::os::windows::process::CommandExt; cmd.creation_flags(0x08000000);}
    let child=cmd.spawn().map_err(|_|"Could not start the official tunnel client.")?;
    *run=Some(Running{child,snapshot,project});
    Ok(())
}

#[tauri::command]
pub fn disconnect_tunnel(tunnel: State<'_,Tunnel>) {tunnel.stop();}

#[derive(serde::Serialize)]
pub struct Status {state:&'static str, project:Option<u64>}
#[tauri::command]
pub async fn tunnel_status(tunnel: State<'_,Tunnel>) -> Result<Status,String> {
    let (project,url)={
        let mut run=tunnel.0.lock().map_err(|_|"Connection unavailable.")?;
        let Some(active)=run.as_mut() else{return Ok(Status{state:"idle",project:None})};
        let project=active.project;
        if active.child.try_wait().map_err(|_|"Cannot inspect tunnel.")?.is_some(){
            *run=None;
            return Ok(Status{state:"failed",project:Some(project)});
        }
        (project,fs::read_to_string(active.snapshot.join("health-url")).unwrap_or_default())
    };
    let port=url.trim().trim_end_matches('/').strip_prefix("http://127.0.0.1:").and_then(|s|s.parse::<u16>().ok());
    let mut ready=false;
    if let Some(port)=port {
        let client=reqwest::Client::builder().no_proxy().redirect(reqwest::redirect::Policy::none()).timeout(Duration::from_secs(2)).build().map_err(|_|"Could not check readiness.")?;
        ready=client.get(format!("http://127.0.0.1:{port}/readyz")).send().await.is_ok_and(|r|r.status().is_success());
    }
    Ok(Status{state:if ready{"ready"}else{"starting"},project:Some(project)})
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::paths::test_support::TestDir;
    #[test]
    fn tunnel_ids_are_saved_per_project(){
        let dir=TestDir::new("tunnel-settings");
        let (first,second)=(format!("tunnel_{}","a".repeat(32)),format!("tunnel_{}","b".repeat(32)));
        write_id(dir.path(),1,&format!(" {first}\n")).unwrap();
        assert_eq!(read_id(dir.path(),1),first);
        assert_eq!(read_id(dir.path(),2),"");
        write_id(dir.path(),2,&second).unwrap();
        assert_eq!(read_id(dir.path(),1),first);
        write_id(dir.path(),1,&second).unwrap();
        assert_eq!(read_id(dir.path(),1),second);
        assert!(write_id(dir.path(),1,"tunnel_bad").is_err());
        assert_eq!(read_id(dir.path(),1),second);
        fs::write(settings_file(dir.path(),1),"damaged").unwrap();
        assert_eq!(read_id(dir.path(),1),"");
    }
    #[test]
    fn an_old_shared_tunnel_id_is_not_assigned_to_a_project(){
        let dir=TestDir::new("tunnel-shared");
        fs::write(dir.path().join("tunnel-id.txt"),format!("tunnel_{}","a".repeat(32))).unwrap();
        assert_eq!(read_id(dir.path(),1),"");
    }
    #[test]
    fn accepts_only_complete_tunnel_ids(){
        assert!(valid_id(&format!("tunnel_{}","a".repeat(32))));
        for id in ["","tunnel_bad","../pantheon","tunnel_1234\n"] {assert!(!valid_id(id));}
    }
}
