#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg_attr(not(windows), allow(dead_code))]
mod paths;
mod storage;
mod assistant;
mod hosted;
mod connection;
mod tunnel;
#[tauri::command]
fn open_provider_web(provider: &str) -> Result<(), String> {
    let url = match provider {
        "openai" => "https://chatgpt.com/#settings/Connectors",
        "anthropic" => "https://claude.ai/",
        _ => return Err("Unknown web provider.".into()),
    };
    #[cfg(windows)]
    {
        let system = std::env::var_os("SystemRoot").ok_or("Windows system folder unavailable.")?;
        std::process::Command::new(std::path::PathBuf::from(system).join("System32/explorer.exe"))
            .arg(url).spawn().map(|_| ()).map_err(|_| "Could not open the browser.".into())
    }
    #[cfg(not(windows))]
    Err(format!("Open {url} in your browser."))
}

use paths::AppPaths;
use storage::{LoadedWorkspace, Storage};
use tauri::State;

#[tauri::command(async)]
fn load_workspace(storage: State<'_, Storage>) -> Result<LoadedWorkspace, String> {
    storage.load().map_err(|err| err.to_string())
}

#[tauri::command(async)]
fn save_workspace(
    storage: State<'_, Storage>,
    snapshot: String,
    expected_revision: i64,
    purge: Option<bool>,
) -> Result<i64, String> {
    storage
        .save(&snapshot, expected_revision, purge.unwrap_or(false))
        .map_err(|err| err.to_string())
}

#[tauri::command(async)]
fn load_backup(storage: State<'_, Storage>) -> Result<Option<String>, String> {
    storage.load_backup().map_err(|err| err.to_string())
}

fn main() {
    let (paths, storage) = match start() {
        Ok(started) => started,
        Err(message) => {
            show_fatal_error(&message);
            std::process::exit(1);
        }
    };
    let webview_dir = paths.webview;

    let result = tauri::Builder::default()

        .manage(hosted::Keys::default())
        .manage(connection::ConnectionRoot(paths.temp))
        .manage(tunnel::Tunnel::default())
        .manage(storage)
        .invoke_handler(tauri::generate_handler![
            load_workspace,
            save_workspace,
            load_backup,
            assistant::list_local_models,
            assistant::local_chat, open_provider_web, connection::export_agent_connection, tunnel::connect_tunnel, tunnel::disconnect_tunnel, tunnel::tunnel_status, tunnel::saved_tunnel_id, hosted::provider_key_present, hosted::set_provider_key, hosted::hosted_models, hosted::hosted_chat
        ])
        .setup(move |app| {
            let window = app.config().app.windows.first().cloned().ok_or("missing main window configuration")?;
            tauri::WebviewWindowBuilder::from_config(app.handle(), &window)?
                .data_directory(webview_dir)
                .build()?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .map(|app| app.run(|handle, event| {
            if matches!(event, tauri::RunEvent::Exit) {
                use tauri::Manager;
                handle.state::<tunnel::Tunnel>().stop();
            }
        }));
    if result.is_err() {
        show_fatal_error("CourseworkAgent could not open its window. Your workspace on drive D: was not changed.");
        std::process::exit(1);
    }
}

fn start() -> Result<(AppPaths, Storage), String> {
    let paths = paths::prepare()?;
    let storage = Storage::open(&paths.database).map_err(|err| err.to_string())?;
    Ok((paths, storage))
}

#[cfg(windows)]
fn show_fatal_error(message: &str) {
    const MB_ICONERROR: u32 = 0x10;
    #[link(name = "user32")]
    extern "system" {
        fn MessageBoxW(hwnd: *mut std::ffi::c_void, text: *const u16, caption: *const u16, kind: u32) -> i32;
    }
    let wide = |text: &str| text.encode_utf16().chain(Some(0)).collect::<Vec<u16>>();
    let (text, caption) = (wide(message), wide("CourseworkAgent"));
    unsafe { MessageBoxW(std::ptr::null_mut(), text.as_ptr(), caption.as_ptr(), MB_ICONERROR) };
}

#[cfg(not(windows))]
fn show_fatal_error(message: &str) {
    eprintln!("{message}");
}
