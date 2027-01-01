use crate::{connection::{export_snapshot, ConnectionRoot, Source}, credentials::Vault};
use serde::{Deserialize, Serialize};
use std::{fs, path::{Path, PathBuf}, process::{Child, Command, Stdio}, sync::{Mutex, MutexGuard}, time::Duration};
use tauri::State;

struct Running { child: Child, snapshot: PathBuf, project: u64 }
#[derive(Default)]
pub struct Tunnel(Mutex<Option<Running>>);

impl Tunnel {
    pub fn stop(&self) {
        if let Ok(mut run) = self.0.lock() { kill(&mut run); }
    }

    fn lock(&self) -> Result<MutexGuard<'_, Option<Running>>, String> {
        self.0.lock().map_err(|_| "Connection unavailable.".into())
    }
}

fn kill(run: &mut Option<Running>) {
    if let Some(mut active) = run.take() {
        let _ = active.child.kill();
        let _ = active.child.wait();
    }
}

/// Drops a client that has already exited so it does not block a new connection.
fn reap(run: &mut Option<Running>) {
    if run.as_mut().is_some_and(|active| !matches!(active.child.try_wait(), Ok(None))) { *run = None; }
}

fn stop_if_project(run: &mut Option<Running>, project: u64) {
    if run.as_ref().is_some_and(|active| active.project == project) { kill(run); }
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

/// `reconnect` is the user's opt-in. `paused` records an explicit disconnect
/// and holds until the user connects again.
#[derive(Clone, Copy, Default, Deserialize, Serialize)]
struct Flags { reconnect: bool, paused: bool }

fn flags_file(root: &Path, project: u64) -> PathBuf {
    root.join(format!("project-{project}-reconnect.json"))
}

fn read_flags(root: &Path, project: u64) -> Flags {
    fs::read(flags_file(root, project)).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok()).unwrap_or_default()
}

fn write_flags(root: &Path, project: u64, flags: Flags) -> Result<(),String> {
    let file = flags_file(root, project);
    let next = file.with_extension("tmp");
    serde_json::to_vec(&flags).map_err(std::io::Error::from)
        .and_then(|bytes| fs::write(&next, bytes)).and_then(|()| fs::rename(&next, &file))
        .map_err(|_|"Could not save this project setting.".into())
}

fn key_name(project: u64) -> String { format!("tunnel-{project}") }

// `created` distinguishes a new project that was given an earlier project's number.
fn key_context(project: u64, created: &str, id: &str) -> String {
    format!("tunnel\0{project}\0{created}\0{}", id.trim())
}

fn remembered_key(vault: &Vault, project: u64, created: &str, id: &str) -> Result<Option<String>,String> {
    vault.load(&key_name(project), &key_context(project, created, id))
}

/// The ID and key to reconnect with, only when the user opted in and has not disconnected.
fn reconnect_key(root: &Path, vault: &Vault, project: u64, created: &str) -> Result<Option<(String,String)>,String> {
    let flags = read_flags(root, project);
    let id = read_id(root, project);
    if !flags.reconnect || flags.paused || id.is_empty() { return Ok(None); }
    Ok(remembered_key(vault, project, created, &id)?.map(|key| (id, key)))
}

fn forget(root: &Path, vault: &Vault, project: u64) -> Result<(),String> {
    vault.forget(&key_name(project))?;
    match fs::remove_file(flags_file(root, project)) {
        Err(err) if err.kind() != std::io::ErrorKind::NotFound => Err("Could not clear automatic reconnect.".into()),
        _ => Ok(()),
    }
}

#[tauri::command]
pub fn saved_tunnel_id(root: State<'_, SettingsRoot>, project:u64) -> String {
    read_id(&root.0,project)
}

#[tauri::command]
pub fn save_project_tunnel(root:State<'_,SettingsRoot>, project:u64, id:String) -> Result<(),String> {
    write_id(&root.0,project,&id)
}

#[derive(Serialize)]
pub struct Memory { remembered: bool, stored: bool, reconnect: bool, paused: bool }

#[tauri::command]
pub fn tunnel_memory(root: State<'_,SettingsRoot>, vault: State<'_,Vault>, project:u64, created:String, id:String) -> Memory {
    let flags = read_flags(&root.0, project);
    Memory {
        remembered: matches!(remembered_key(&vault, project, &created, &id), Ok(Some(_))),
        stored: vault.stored(&key_name(project)),
        reconnect: flags.reconnect,
        paused: flags.paused,
    }
}

/// Changes the opt-in without connecting. An earlier disconnect stays in force.
#[tauri::command]
pub fn set_tunnel_reconnect(root: State<'_,SettingsRoot>, vault: State<'_,Vault>, project:u64, reconnect:bool) -> Result<(),String> {
    if reconnect && !vault.stored(&key_name(project)) { return Err("Remember the tunnel key first.".into()); }
    let flags = read_flags(&root.0, project);
    write_flags(&root.0, project, Flags { reconnect, ..flags })
}

/// Removes the remembered key. A running connection stays up until disconnected.
#[tauri::command]
pub fn forget_tunnel_key(root: State<'_,SettingsRoot>, vault: State<'_,Vault>, project:u64) -> Result<(),String> {
    forget(&root.0, &vault, project)
}

/// Used when a project is moved to Trash.
#[tauri::command]
pub fn stop_project_tunnel(tunnel: State<'_,Tunnel>, project:u64) -> Result<(),String> {
    let mut run = tunnel.lock()?;
    stop_if_project(&mut run, project);
    Ok(())
}

/// Used when a project is permanently deleted.
#[tauri::command]
pub fn forget_project_tunnel(root: State<'_,SettingsRoot>, vault: State<'_,Vault>, tunnel: State<'_,Tunnel>, project:u64) -> Result<(),String> {
    let mut run = tunnel.lock()?;
    stop_if_project(&mut run, project);
    let _ = fs::remove_file(settings_file(&root.0, project));
    forget(&root.0, &vault, project)
}

fn tools_dir() -> Result<PathBuf,String> {
    std::env::current_exe().ok().and_then(|p| p.parent().map(|p| p.join("tunnel-tools"))).ok_or("Could not locate the tunnel tools.".into())
}

fn quoted_path(path: &Path) -> String {
    format!("\"{}\"",path.to_string_lossy().replace('\\',"/"))
}

fn start(root: &ConnectionRoot, project: u64, sources: Vec<Source>, id: &str, key: &str) -> Result<Running,String> {
    let tools=tools_dir()?;
    let client=tools.join("tunnel-client.exe");
    let node=tools.join("node.exe");
    if !client.is_file() || !node.is_file() {return Err("This build is missing its tunnel tools.".into());}
    let snapshot=PathBuf::from(export_snapshot(root,project,sources)?);
    let command=format!("{} {}",quoted_path(&node),quoted_path(&snapshot.join("project-mcp.mjs")));
    let profile=serde_json::json!({"config_version":1,"control_plane":{"base_url":"https://api.openai.com","tunnel_id":id,"api_key":"env:CONTROL_PLANE_API_KEY"},"health":{"listen_addr":"127.0.0.1:0","url_file":snapshot.join("health-url")},"admin_ui":{"open_browser":false},"mcp":{"commands":[{"channel":"main","command":command}]}});
    fs::write(snapshot.join("pantheon.yaml"),profile.to_string()).map_err(|_|"Could not prepare the tunnel profile.")?;
    let mut cmd=Command::new(client);
    cmd.current_dir(&tools).args(["run","--profile","pantheon","--profile-dir"]).arg(&snapshot)
        .env("CONTROL_PLANE_API_KEY",key).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    #[cfg(windows)]
    {use std::os::windows::process::CommandExt; cmd.creation_flags(0x08000000);}
    let child=cmd.spawn().map_err(|_|"Could not start the official tunnel client.")?;
    Ok(Running{child,snapshot,project})
}

/// An empty `key` uses the one remembered for this project and tunnel ID.
#[tauri::command(async)]
#[allow(clippy::too_many_arguments)]
pub fn connect_tunnel(root: State<'_,ConnectionRoot>, settings: State<'_,SettingsRoot>, vault: State<'_,Vault>, tunnel: State<'_,Tunnel>, project:u64, created:String, sources: Vec<Source>, id:String, key:String, remember:bool, reconnect:bool) -> Result<(),String> {
    let id=id.trim();
    if !valid_id(id) {return Err("Enter the tunnel ID from OpenAI.".into());}
    let mut run=tunnel.lock()?;
    reap(&mut run);
    if run.is_some() {return Err("Disconnect the current project before connecting another.".into());}
    let key=match key.trim() {
        "" => remembered_key(&vault,project,&created,id)?.ok_or("Enter your tunnel runtime key.")?,
        typed => typed.to_owned(),
    };
    write_id(&settings.0,project,id)?;
    if remember { vault.save(&key_name(project),&key_context(project,&created,id),&key)?; }
    let reconnect=reconnect && vault.stored(&key_name(project));
    write_flags(&settings.0,project,Flags{reconnect,paused:false})?;
    *run=Some(start(&root,project,sources,id,&key)?);
    Ok(())
}

/// Called when a project is opened. Never replaces another project's connection.
#[tauri::command(async)]
pub fn reconnect_tunnel(root: State<'_,ConnectionRoot>, settings: State<'_,SettingsRoot>, vault: State<'_,Vault>, tunnel: State<'_,Tunnel>, project:u64, created:String, sources: Vec<Source>) -> Result<&'static str,String> {
    // The lock is taken first so a disconnect cannot slip between the check and the start.
    let mut run=tunnel.lock()?;
    reap(&mut run);
    let Some((id,key))=reconnect_key(&settings.0,&vault,project,&created)? else {return Ok("off")};
    if let Some(active)=run.as_ref() {
        return Ok(if active.project==project {"started"} else {"busy"});
    }
    *run=Some(start(&root,project,sources,&id,&key)?);
    Ok("started")
}

#[tauri::command]
pub fn disconnect_tunnel(settings: State<'_,SettingsRoot>, tunnel: State<'_,Tunnel>) -> Result<(),String> {
    let mut run=tunnel.lock()?;
    let Some(project)=run.as_ref().map(|active| active.project) else {return Ok(())};
    kill(&mut run);
    let flags=read_flags(&settings.0,project);
    write_flags(&settings.0,project,Flags{paused:true,..flags})
        .map_err(|_|"Disconnected, but automatic reconnect could not be paused. Forget the tunnel key to stop it.".into())
}

#[derive(serde::Serialize)]
pub struct Status {state:&'static str, project:Option<u64>}
#[tauri::command]
pub async fn tunnel_status(tunnel: State<'_,Tunnel>) -> Result<Status,String> {
    let (project,url)={
        let mut run=tunnel.lock()?;
        let Some(active)=run.as_mut() else{return Ok(Status{state:"idle",project:None})};
        let project=active.project;
        // An exited client is kept until the next connect so every view can report it.
        if active.child.try_wait().map_err(|_|"Cannot inspect tunnel.")?.is_some(){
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
    #[cfg(windows)]
    #[test]
    fn reconnects_only_the_opted_in_project_and_tunnel_until_disconnected(){
        let dir=TestDir::new("tunnel-reconnect");
        let vault=Vault::new(dir.path());
        let (id,other)=(format!("tunnel_{}","a".repeat(32)),format!("tunnel_{}","b".repeat(32)));
        let get=|project,created:&str| reconnect_key(dir.path(),&vault,project,created);
        write_id(dir.path(),1,&id).unwrap();
        vault.save(&key_name(1),&key_context(1,"first",&id),"synthetic-key").unwrap();
        assert!(get(1,"first").unwrap().is_none());
        write_flags(dir.path(),1,Flags{reconnect:true,paused:false}).unwrap();
        assert_eq!(get(1,"first").unwrap(),Some((id.clone(),"synthetic-key".to_owned())));
        assert!(get(2,"first").unwrap().is_none());
        assert!(get(1,"later").is_err());
        write_id(dir.path(),1,&other).unwrap();
        assert!(get(1,"first").is_err());
        write_id(dir.path(),1,&id).unwrap();
        write_flags(dir.path(),1,Flags{reconnect:true,paused:true}).unwrap();
        assert!(get(1,"first").unwrap().is_none());
        forget(dir.path(),&vault,1).unwrap();
        assert!(!vault.stored(&key_name(1)));
        assert!(!read_flags(dir.path(),1).reconnect);
    }
}
