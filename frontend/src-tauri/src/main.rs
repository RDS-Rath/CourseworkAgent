#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg_attr(not(windows), allow(dead_code))]
mod paths;
mod storage;
mod assistant;
mod audit;
mod hosted;
mod connection;
mod credentials;
mod tunnel;
mod ocr;
mod export_work;
#[tauri::command]
fn open_provider_web(provider: &str) -> Result<(), String> {
    let url = match provider {
        "openai" => "https://chatgpt.com/settings/plugins-settings",
        "anthropic" => "https://claude.ai/",
        _ => return Err("Unknown web provider.".into()),
    };
    #[cfg(windows)]
    {
        #[link(name = "shell32")]
        extern "system" {
            fn ShellExecuteW(hwnd: usize, verb: *const u16, file: *const u16, args: *const u16, dir: *const u16, show: i32) -> isize;
        }
        let target: Vec<u16> = url.encode_utf16().chain(Some(0)).collect();
        let null = std::ptr::null();
        // A null verb uses the registered default action for this HTTPS URL.
        let result = unsafe { ShellExecuteW(0, null, target.as_ptr(), null, null, 1) };
        if result > 32 { Ok(()) } else { Err(format!("Windows could not open the default browser ({result}).")) }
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
        .manage(export_work::ExportRoot(paths.root.clone()))
        .manage(connection::ConnectionRoot(paths.temp))
        .manage(credentials::Vault::new(&paths.root))
        .manage(tunnel::SettingsRoot(paths.root))
        .manage(tunnel::Tunnel::default())
        .manage(storage)
        .invoke_handler(tauri::generate_handler![
            load_workspace,
            save_workspace,
            load_backup,
            assistant::list_local_models,
            assistant::local_chat, open_provider_web, connection::export_agent_connection, tunnel::connect_tunnel, tunnel::disconnect_tunnel, tunnel::tunnel_status, tunnel::saved_tunnel_id, tunnel::save_project_tunnel, tunnel::tunnel_memory, tunnel::set_tunnel_reconnect, tunnel::forget_tunnel_key, tunnel::stop_project_tunnel, tunnel::forget_project_tunnel, tunnel::reconnect_tunnel, hosted::connect_provider, hosted::forget_provider_key, hosted::provider_key_status,hosted::hosted_models, hosted::hosted_chat, ocr::ocr_page, audit::audit_runtime, audit::run_table_audit, export_work::export_work_file, export_work::export_submission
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
