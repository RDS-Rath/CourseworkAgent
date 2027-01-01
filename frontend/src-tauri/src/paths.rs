use std::{
    fs, io,
    path::{Path, PathBuf},
};

pub const TEST_MODE_ENV: &str = "COURSEWORKAGENT_TEST_MODE";

const DATA_DIR: &str = "CourseworkAgentData";
const QA_DIR: &str = "qa-workspace";
const DATABASE_FILE: &str = "workspace.sqlite3";
const WEBVIEW_DIR: &str = "webview";
const TEMP_DIR: &str = "temp";
const MAX_USERNAME_CHARS: usize = 64;

#[cfg_attr(not(any(windows, test)), allow(dead_code))]
const LOCAL_DIR: &str = ".local";
#[cfg_attr(not(any(windows, test)), allow(dead_code))]
const ROOT_MARKER: &str = ".courseworkagent-root";

const DRIVE_UNAVAILABLE: &str = "CourseworkAgent keeps all of its data on drive D:, but a writable local D: drive is not available. Connect or restore drive D: and start CourseworkAgent again.";
const FOLDER_UNAVAILABLE: &str = "CourseworkAgent could not create its data folder on drive D:. Check that the .local\\CourseworkAgentData folder in the CourseworkAgent folder is writable and start CourseworkAgent again.";
const FOLDER_UNSAFE: &str = "CourseworkAgent's data folder on drive D: is a link or is redirected to another location, so it was not opened. Remove the link in or above the .local\\CourseworkAgentData folder and start CourseworkAgent again.";
const USERNAME_UNSAFE: &str = "CourseworkAgent could not work out a safe folder name from the Windows user name, so it did not start.";
#[cfg_attr(not(any(windows, test)), allow(dead_code))]
const APP_OFF_DRIVE: &str = "CourseworkAgent keeps its data in a .local folder beside the app on drive D:, but the app is not running from a real folder on drive D:. Move CourseworkAgent into a folder on drive D: and start it again.";
#[cfg_attr(not(any(windows, test)), allow(dead_code))]
const ROOT_FORBIDDEN: &str = "CourseworkAgent does not create its .local data folder directly in the root of drive D:. Move CourseworkAgent (and its .courseworkagent-root file, if any) into a folder on drive D: and start it again.";

#[derive(Debug, Clone)]
pub struct AppPaths {
    pub root: PathBuf,
    pub database: PathBuf,
    pub webview: PathBuf,
    pub temp: PathBuf,
}

/// Resolves the D:-only data folders (see `data_base`), verifies them and points the webview
/// profile and temporary files at them. Must run before Tauri starts.
#[cfg(windows)]
pub fn prepare() -> Result<AppPaths, String> {
    let drive = Path::new(r"D:\");
    if !local_drive(r"D:\") || !drive.is_dir() {
        return Err(DRIVE_UNAVAILABLE.into());
    }
    let username = std::env::var_os("USERNAME")
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default();
    let test_mode = std::env::var_os(TEST_MODE_ENV).is_some_and(|value| value == "1");
    let name = sanitise_username(&username).ok_or(USERNAME_UNSAFE)?;
    // Resolve links and SUBST drives first, so a redirected location is never written to.
    let exe = std::env::current_exe()
        .and_then(fs::canonicalize)
        .map_err(|_| APP_OFF_DRIVE.to_string())?;
    let exe = exe.to_string_lossy();
    let exe = exe.strip_prefix(r"\\?\").unwrap_or(&*exe);
    let exe = match exe.get(..3) {
        Some(prefix) if prefix.eq_ignore_ascii_case(r"D:\") => drive.join(&exe[3..]),
        _ => PathBuf::from(exe),
    };
    let base = data_base(&exe, drive, &name)?;
    let paths = prepare_under(&base, &username, test_mode)?;
    std::env::set_var("WEBVIEW2_USER_DATA_FOLDER", &paths.webview);
    std::env::set_var("TMP", &paths.temp);
    std::env::set_var("TEMP", &paths.temp);
    Ok(paths)
}

#[cfg(not(windows))]
pub fn prepare() -> Result<AppPaths, String> {
    Err("CourseworkAgent desktop storage is only available on Windows.".into())
}

#[cfg(windows)]
fn local_drive(root: &str) -> bool {
    const DRIVE_REMOVABLE: u32 = 2;
    const DRIVE_FIXED: u32 = 3;
    #[link(name = "kernel32")]
    extern "system" {
        fn GetDriveTypeW(root_path_name: *const u16) -> u32;
    }
    let wide: Vec<u16> = root.encode_utf16().chain(Some(0)).collect();
    let kind = unsafe { GetDriveTypeW(wide.as_ptr()) };
    kind == DRIVE_FIXED || kind == DRIVE_REMOVABLE
}

/// Keeps letters, digits, `-` and `_`; everything else (separators, dots,
/// spaces, control characters) becomes `_`, so the result is one safe folder name.
pub fn sanitise_username(raw: &str) -> Option<String> {
    let name: String = raw
        .trim()
        .chars()
        .take(MAX_USERNAME_CHARS)
        .map(|c| if c.is_alphanumeric() || c == '-' || c == '_' { c } else { '_' })
        .collect();
    if !name.chars().any(char::is_alphanumeric) {
        return None;
    }
    Some(if is_reserved_name(&name) { format!("user_{name}") } else { name })
}

fn is_reserved_name(name: &str) -> bool {
    let upper = name.to_ascii_uppercase();
    matches!(upper.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || (upper.len() == 4
            && (upper.starts_with("COM") || upper.starts_with("LPT"))
            && upper.ends_with(|c: char| c.is_ascii_digit()))
}

/// Picks the folder that holds `CourseworkAgentData`. The nearest folder above
/// the executable with a plain `.courseworkagent-root` file wins and its
/// `.local` is used. Without a marker, an existing Preview 1 workspace directly
/// on the drive keeps working; otherwise `.local` beside the executable is
/// used. `.local` is never created in the drive root or off the drive.
#[cfg_attr(not(any(windows, test)), allow(dead_code))]
fn data_base(exe: &Path, drive: &Path, name: &str) -> Result<PathBuf, String> {
    let exe_dir = exe.parent().filter(|dir| dir.starts_with(drive));
    let marked = exe_dir.and_then(|dir| dir.ancestors().take_while(|dir| dir.starts_with(drive)).find(|dir| has_marker(dir)));
    if marked.is_none() {
        let legacy = drive.join(DATA_DIR).join(name).join(DATABASE_FILE);
        if fs::symlink_metadata(&legacy).is_ok_and(|meta| meta.is_file()) {
            return Ok(drive.to_path_buf());
        }
    }
    let home = marked.or(exe_dir).ok_or(APP_OFF_DRIVE)?;
    if home == drive || home.parent().is_none() {
        return Err(ROOT_FORBIDDEN.into());
    }
    let base = home.join(LOCAL_DIR);
    match fs::create_dir(&base) {
        Ok(()) => {}
        Err(err) if err.kind() == io::ErrorKind::AlreadyExists => {}
        Err(_) => return Err(FOLDER_UNAVAILABLE.into()),
    }
    ensure_plain(&base, true)?;
    Ok(base)
}

#[cfg_attr(not(any(windows, test)), allow(dead_code))]
fn has_marker(dir: &Path) -> bool {
    fs::symlink_metadata(dir.join(ROOT_MARKER)).is_ok_and(|meta| meta.is_file() && !is_redirected(&meta))
}

pub fn prepare_under(drive_root: &Path, username: &str, test_mode: bool) -> Result<AppPaths, String> {
    let name = sanitise_username(username).ok_or(USERNAME_UNSAFE)?;
    let data_root = drive_root.join(DATA_DIR);
    let user_root = data_root.join(name);
    let root = if test_mode { user_root.join(QA_DIR) } else { user_root.clone() };
    let paths = AppPaths {
        database: root.join(DATABASE_FILE),
        webview: root.join(WEBVIEW_DIR),
        temp: root.join(TEMP_DIR),
        root,
    };
    for dir in [&data_root, &user_root, &paths.root, &paths.webview, &paths.temp] {
        match fs::create_dir(dir) {
            Ok(()) => {}
            Err(err) if err.kind() == io::ErrorKind::AlreadyExists => {}
            Err(_) => return Err(FOLDER_UNAVAILABLE.into()),
        }
        ensure_plain(dir, true)?;
    }
    if fs::symlink_metadata(&paths.database).is_ok() {
        ensure_plain(&paths.database, false)?;
    }
    ensure_resolves_in_place(&paths.root)?;
    Ok(paths)
}

pub(crate) fn ensure_plain(path: &Path, directory: bool) -> Result<(), String> {
    let meta = fs::symlink_metadata(path).map_err(|_| FOLDER_UNAVAILABLE.to_string())?;
    let expected_kind = if directory { meta.is_dir() } else { meta.is_file() };
    if is_redirected(&meta) || !expected_kind {
        return Err(FOLDER_UNSAFE.into());
    }
    Ok(())
}

#[cfg(windows)]
fn is_redirected(meta: &fs::Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;
    meta.file_type().is_symlink() || meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0
}

#[cfg(not(windows))]
fn is_redirected(meta: &fs::Metadata) -> bool {
    meta.file_type().is_symlink()
}

/// Rejects a drive or folder that really lives somewhere else (for example a
/// SUBST drive pointing at C:).
#[cfg(windows)]
fn ensure_resolves_in_place(root: &Path) -> Result<(), String> {
    let resolved = fs::canonicalize(root).map_err(|_| FOLDER_UNAVAILABLE.to_string())?;
    let resolved = resolved.to_string_lossy();
    let resolved = resolved.strip_prefix(r"\\?\").unwrap_or(&*resolved);
    if resolved.to_lowercase() != root.to_string_lossy().to_lowercase() {
        return Err(FOLDER_UNSAFE.into());
    }
    Ok(())
}

#[cfg(not(windows))]
fn ensure_resolves_in_place(_root: &Path) -> Result<(), String> {
    Ok(())
}

#[cfg(test)]
pub mod test_support {
    use std::{
        fs,
        path::{Path, PathBuf},
        sync::atomic::{AtomicUsize, Ordering},
    };

    static NEXT: AtomicUsize = AtomicUsize::new(0);

    /// A unique scratch folder that is removed on drop. It lives under the
    /// system temporary folder (TEMP), in CourseworkAgentTestTmp.
    pub struct TestDir(PathBuf);

    impl TestDir {
        pub fn new(label: &str) -> Self {
            let base = std::env::temp_dir().join("CourseworkAgentTestTmp");
            let dir = base.join(format!(
                "{label}-{}-{}",
                std::process::id(),
                NEXT.fetch_add(1, Ordering::Relaxed)
            ));
            fs::create_dir_all(&dir).expect("failed to create the test folder");
            let dir = fs::canonicalize(&dir).expect("failed to resolve the test folder");
            let dir = match dir.to_str().and_then(|text| text.strip_prefix(r"\\?\")) {
                Some(plain) => PathBuf::from(plain),
                None => dir,
            };
            Self(dir)
        }

        pub fn path(&self) -> &Path {
            &self.0
        }
    }

    impl Drop for TestDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{test_support::TestDir, *};

    #[test]
    fn username_is_reduced_to_one_safe_folder_name() {
        assert_eq!(sanitise_username("alice").as_deref(), Some("alice"));
        assert_eq!(sanitise_username(" Jo Bloggs ").as_deref(), Some("Jo_Bloggs"));
        assert_eq!(sanitise_username(r"..\..\Windows").as_deref(), Some("______Windows"));
        assert_eq!(sanitise_username("a/b:c*d").as_deref(), Some("a_b_c_d"));
        assert_eq!(sanitise_username("nul").as_deref(), Some("user_nul"));
        assert_eq!(sanitise_username("COM1").as_deref(), Some("user_COM1"));
        assert_eq!(sanitise_username(""), None);
        assert_eq!(sanitise_username(".."), None);
        assert_eq!(sanitise_username(r"\/"), None);
        let long = sanitise_username(&"x".repeat(500)).unwrap();
        assert_eq!(long.chars().count(), MAX_USERNAME_CHARS);
    }

    #[test]
    fn layout_stays_under_the_user_root() {
        let dir = TestDir::new("paths");
        let paths = prepare_under(dir.path(), r"..\evil user", false).unwrap();
        let user_root = dir.path().join(DATA_DIR).join("___evil_user");
        assert_eq!(paths.root, user_root);
        assert_eq!(paths.database, user_root.join("workspace.sqlite3"));
        assert!(paths.webview.starts_with(&user_root) && paths.webview.is_dir());
        assert!(paths.temp.starts_with(&user_root) && paths.temp.is_dir());
    }

    #[test]
    fn test_mode_uses_the_fixed_qa_folder() {
        let dir = TestDir::new("paths-qa");
        let paths = prepare_under(dir.path(), "alice", true).unwrap();
        let qa_root = dir.path().join(DATA_DIR).join("alice").join("qa-workspace");
        assert_eq!(paths.root, qa_root);
        assert_eq!(paths.database, qa_root.join("workspace.sqlite3"));
        assert!(paths.webview.starts_with(&qa_root));
        assert!(paths.temp.starts_with(&qa_root));
    }

    fn fake_exe(dir: &Path) -> PathBuf {
        fs::create_dir_all(dir).unwrap();
        dir.join("CourseworkAgent.exe")
    }

    #[test]
    fn nearest_marker_above_the_exe_selects_its_local_folder() {
        let dir = TestDir::new("paths-marker");
        let project = dir.path().join("project");
        let nested = project.join(LOCAL_DIR).join("build").join("release");
        let exe = fake_exe(&nested);
        fs::write(project.join(ROOT_MARKER), b"").unwrap();
        fs::create_dir_all(dir.path().join(DATA_DIR).join("alice")).unwrap();
        fs::write(dir.path().join(DATA_DIR).join("alice").join(DATABASE_FILE), b"").unwrap();
        let base = data_base(&exe, dir.path(), "alice").unwrap();
        assert_eq!(base, project.join(LOCAL_DIR));
        assert!(!nested.join(LOCAL_DIR).exists());
        let paths = prepare_under(&base, "alice", false).unwrap();
        assert_eq!(paths.root, project.join(LOCAL_DIR).join(DATA_DIR).join("alice"));
    }

    #[test]
    fn without_a_marker_only_an_existing_workspace_uses_the_drive_folder() {
        let dir = TestDir::new("paths-legacy");
        let exe = fake_exe(&dir.path().join("app"));
        let base = data_base(&exe, dir.path(), "alice").unwrap();
        assert_eq!(base, dir.path().join("app").join(LOCAL_DIR));
        assert!(!dir.path().join(DATA_DIR).exists());

        let legacy = dir.path().join(DATA_DIR).join("alice");
        fs::create_dir_all(&legacy).unwrap();
        assert_eq!(data_base(&exe, dir.path(), "alice").unwrap(), dir.path().join("app").join(LOCAL_DIR));
        fs::write(legacy.join(DATABASE_FILE), b"").unwrap();
        assert_eq!(data_base(&exe, dir.path(), "alice").unwrap(), dir.path());
        assert_eq!(data_base(&exe, dir.path(), "bob").unwrap(), dir.path().join("app").join(LOCAL_DIR));
    }

    #[test]
    fn local_folder_is_never_created_in_the_drive_root_or_off_the_drive() {
        let dir = TestDir::new("paths-root");
        let drive = dir.path().join("drive");
        let exe = fake_exe(&drive);
        assert!(data_base(&exe, &drive, "alice").is_err());
        let nested = fake_exe(&drive.join("app"));
        fs::write(drive.join(ROOT_MARKER), b"").unwrap();
        assert!(data_base(&nested, &drive, "alice").is_err());
        let outside = fake_exe(&dir.path().join("elsewhere"));
        assert!(data_base(&outside, &drive, "alice").is_err());
        assert!(!drive.join(LOCAL_DIR).exists());
        assert!(!dir.path().join("elsewhere").join(LOCAL_DIR).exists());
    }

    #[test]
    fn unusable_username_or_blocked_folder_is_an_error() {
        let dir = TestDir::new("paths-bad");
        assert!(prepare_under(dir.path(), "...", false).is_err());
        fs::write(dir.path().join(DATA_DIR), b"not a folder").unwrap();
        assert!(prepare_under(dir.path(), "alice", false).is_err());
    }
}
