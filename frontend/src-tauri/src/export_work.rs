//! Saves a file the student exported from Work. Each export gets a new folder under
//! `<workspace>/exports`, so an existing file is never replaced and the name is kept exactly.

use crate::paths::ensure_plain;
use std::{
    fs::{self, File, OpenOptions},
    io::{self, Write},
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::State;

const EXPORTS_DIR: &str = "exports";
/// Largest export accepted, in bytes (4 MiB).
pub const MAX_EXPORT_BYTES: usize = 4 * 1024 * 1024;
const MAX_NAME_CHARS: usize = 120;
const MAX_FOLDER_ATTEMPTS: u32 = 100;

/// Office packages. They are zip files, so they must start with the zip signature.
const OFFICE_TYPES: &[&str] = &["docx", "pptx"];
/// Plain text formats. They must not contain NUL bytes.
const TEXT_TYPES: &[&str] = &[
    "txt", "md", "markdown", "csv", "tsv", "json", "jsonl", "yaml", "yml", "toml", "ini", "xml", "tex", "bib", "rst", "log", "ipynb",
];
/// Source exports are saved as data. The export command never runs them.
const SOURCE_TYPES: &[&str] = &[
    "py", "rs", "java", "kt", "c", "h", "cpp", "hpp", "cc", "cs", "go", "rb", "sql", "r", "ts", "tsx", "jsx",
    "html", "htm", "css", "scss", "svg", "js", "mjs", "cjs", "hpp", "php", "swift", "scala", "m", "jl", "lua", "pl", "sh", "ps1", "dart", "hs", "ml", "vhdl", "v", "asm", "mmd", "dot",
];

const ZIP_SIGNATURE: &[u8] = b"PK\x03\x04";



const NAME_LENGTH: &str = "Choose a file name of 1 to 120 characters, so it was not saved.";
const NAME_CHARACTERS: &str = "The file name contains a character Windows does not allow. Remove slashes, colons, quotes, control characters or any of < > | ? *.";
const NAME_SHAPE: &str = "The file name cannot start with a dot or a space, or end with a dot or a space.";
const NAME_RESERVED: &str = "Windows reserves that name for a device. Choose a different file name.";
const NAME_TYPE: &str = "Export as .docx, .pptx, a text format such as .md or .csv, or a source file such as .py.";
const SIZE_LIMIT: &str = "The export is larger than 4 MiB, so it was not saved.";
const EMPTY: &str = "The export is empty, so it was not saved.";

const CONTENT: &str = "The file contents do not match its type, so it was not saved.";
const FOLDER_UNSAFE: &str = "The exports folder in your CourseworkAgent workspace is a link or is redirected, so the export was not saved. Remove the link and try again.";
const FOLDER_UNAVAILABLE: &str = "CourseworkAgent could not create a folder for this export in your workspace. Check that the workspace is writable and try again.";
const WRITE_FAILED: &str = "CourseworkAgent could not finish writing the export, so the partial file was removed. Try again.";

/// The workspace folder that exports are written under (the same root as the database).
pub struct ExportRoot(pub PathBuf);

#[derive(Clone, Copy)]
enum Kind {
    Office,
    Text,
}

#[tauri::command(async)]
pub fn export_work_file(root: State<'_, ExportRoot>, filename: String, bytes: Vec<u8>) -> Result<String, String> {
    export_into(&root.0, &filename, &bytes)
}

/// Largest submission package accepted, in bytes (64 MiB).
const MAX_PACKAGE_BYTES: usize = 64 * 1024 * 1024;
const PACKAGE_REQUEST: &str = "The submission package request was not understood, so it was not saved.";
const PACKAGE_SIZE: &str = "The submission package is larger than 64 MiB, so it was not saved.";

/// Saves a submission ZIP. The caller supplies only the bytes and whether it is a draft;
/// the file name and folder are chosen here.
#[tauri::command(async)]
pub fn export_submission(root: State<'_, ExportRoot>, request: tauri::ipc::Request<'_>) -> Result<String, String> {
    let draft = match request.headers().get("x-pantheon-package").and_then(|value| value.to_str().ok()) {
        Some("draft") => true,
        Some("complete") => false,
        _ => return Err(PACKAGE_REQUEST.into()),
    };
    match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) => export_package_into(&root.0, draft, bytes),
        // Tauri sends a number array instead when its raw IPC transport is unavailable.
        tauri::ipc::InvokeBody::Json(value) => {
            let bytes: Vec<u8> = serde::Deserialize::deserialize(value).map_err(|_| PACKAGE_REQUEST.to_string())?;
            export_package_into(&root.0, draft, &bytes)
        }
    }
}

fn export_package_into(root: &Path, draft: bool, bytes: &[u8]) -> Result<String, String> {
    if bytes.len() > MAX_PACKAGE_BYTES {
        return Err(PACKAGE_SIZE.into());
    }
    if !bytes.starts_with(ZIP_SIGNATURE) {
        return Err(CONTENT.into());
    }
    let filename = if draft { "pantheon-draft-submission.zip" } else { "pantheon-submission.zip" };
    let exports = prepare_exports(root)?;
    let folder = create_fresh_folder(&exports)?;
    let path = write_new_file(&folder, filename, bytes)?;
    absolute_path(&path)
}

/// Validates the name and contents, then writes them to a new folder under `root/exports`.
/// Returns the absolute path of the saved file.
pub fn export_into(root: &Path, filename: &str, bytes: &[u8]) -> Result<String, String> {
    let kind = check_name(filename)?;
    check_contents(kind, bytes)?;
    let exports = prepare_exports(root)?;
    let folder = create_fresh_folder(&exports)?;
    let path = write_new_file(&folder, filename, bytes)?;
    absolute_path(&path)
}

fn check_name(name: &str) -> Result<Kind, String> {
    if name.is_empty() || name.chars().count() > MAX_NAME_CHARS {
        return Err(NAME_LENGTH.into());
    }
    if name.chars().any(|c| c.is_control() || "<>:\"/\\|?*".contains(c)) {
        return Err(NAME_CHARACTERS.into());
    }
    if name.starts_with(['.', ' ']) || name.ends_with(['.', ' ']) {
        return Err(NAME_SHAPE.into());
    }
    let (_, extension) = name.rsplit_once('.').ok_or_else(|| NAME_TYPE.to_string())?;
    // Windows applies the device-name rule to the text before the first dot and ignores trailing spaces.
    let base = name.split('.').next().unwrap_or("").trim_end_matches(' ');
    if is_reserved(base) {
        return Err(NAME_RESERVED.into());
    }
    let extension = extension.to_ascii_lowercase();
    kind_of(&extension).ok_or_else(|| NAME_TYPE.to_string())
}

fn kind_of(extension: &str) -> Option<Kind> {
    if OFFICE_TYPES.contains(&extension) {
        Some(Kind::Office)
    } else if TEXT_TYPES.contains(&extension) || SOURCE_TYPES.contains(&extension) {
        Some(Kind::Text)
    } else {
        None
    }
}

fn is_reserved(base: &str) -> bool {
    let upper = base.to_ascii_uppercase();
    if matches!(upper.as_str(), "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$") {
        return true;
    }
    let device_number = upper.strip_prefix("COM").or_else(|| upper.strip_prefix("LPT"));
    matches!(device_number, Some("1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "Ã‚Â¹" | "Ã‚Â²" | "Ã‚Â³"))
}

fn check_contents(kind: Kind, bytes: &[u8]) -> Result<(), String> {
    if bytes.is_empty() {
        return Err(EMPTY.into());
    }
    if bytes.len() > MAX_EXPORT_BYTES {
        return Err(SIZE_LIMIT.into());
    }

    let matches_type = match kind {
        Kind::Office => bytes.starts_with(ZIP_SIGNATURE),
        Kind::Text => !bytes.contains(&0) && std::str::from_utf8(bytes).is_ok(),
    };
    if matches_type {
        Ok(())
    } else {
        Err(CONTENT.into())
    }
}

fn prepare_exports(root: &Path) -> Result<PathBuf, String> {
    let exports = root.join(EXPORTS_DIR);
    match fs::create_dir(&exports) {
        Ok(()) => {}
        Err(err) if err.kind() == io::ErrorKind::AlreadyExists => {}
        Err(_) => return Err(FOLDER_UNAVAILABLE.into()),
    }
    ensure_plain(root, true).map_err(|_| FOLDER_UNAVAILABLE.to_string())?;
    // Rejects a link, junction or file in place of the exports folder.
    ensure_plain(&exports, true).map_err(|_| FOLDER_UNSAFE.to_string())?;
    Ok(exports)
}

/// `create_dir` is atomic, so two exports can never share a folder. A name that is already
/// taken is skipped and the next one is tried.
fn create_fresh_folder(exports: &Path) -> Result<PathBuf, String> {
    let stamp = SystemTime::now().duration_since(UNIX_EPOCH).map(|time| time.as_millis()).unwrap_or(0);
    for attempt in 0..MAX_FOLDER_ATTEMPTS {
        let name = if attempt == 0 {
            format!("export-{stamp}")
        } else {
            format!("export-{stamp}-{attempt}")
        };
        let folder = exports.join(name);
        match fs::create_dir(&folder) {
            Ok(()) => {
                ensure_plain(&folder, true).map_err(|_| FOLDER_UNSAFE.to_string())?;
                return Ok(folder);
            }
            Err(err) if err.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(_) => return Err(FOLDER_UNAVAILABLE.into()),
        }
    }
    Err(FOLDER_UNAVAILABLE.into())
}

/// Creates the file with `create_new`, so an existing file is never opened for writing. If the
/// write fails, only the file this call created is removed, along with its empty folder.
fn write_new_file(folder: &Path, filename: &str, bytes: &[u8]) -> Result<PathBuf, String> {
    let path = folder.join(filename);
    let mut file = match OpenOptions::new().write(true).create_new(true).open(&path) {
        Ok(file) => file,
        Err(_) => {
            let _ = fs::remove_dir(folder);
            return Err(WRITE_FAILED.into());
        }
    };
    if write_all_checked(&mut file, bytes).is_err() {
        // The file must be closed before Windows allows it to be deleted.
        drop(file);
        let _ = fs::remove_file(&path);
        let _ = fs::remove_dir(folder);
        return Err(WRITE_FAILED.into());
    }
    Ok(path)
}

fn write_all_checked(file: &mut File, bytes: &[u8]) -> io::Result<()> {
    file.write_all(bytes)?;
    file.sync_all()?;
    if file.metadata()?.len() != bytes.len() as u64 {
        return Err(io::Error::new(io::ErrorKind::WriteZero, "the saved file is shorter than the export"));
    }
    Ok(())
}

fn absolute_path(path: &Path) -> Result<String, String> {
    let resolved = fs::canonicalize(path).map_err(|_| WRITE_FAILED.to_string())?;
    let text = resolved.to_string_lossy().into_owned();
    let plain = text.strip_prefix(r"\\?\").unwrap_or(text.as_str());
    Ok(plain.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::paths::test_support::TestDir;

    fn office_bytes() -> Vec<u8> {
        let mut bytes = ZIP_SIGNATURE.to_vec();
        bytes.extend_from_slice(b"package body");
        bytes
    }

    #[test]
    fn saves_the_exact_name_in_a_fresh_folder() {
        let dir = TestDir::new("export-ok");
        let out = export_into(dir.path(), "Brief notes v2.DOCX", &office_bytes()).unwrap();
        let saved = Path::new(&out);
        assert!(saved.is_absolute());
        assert_eq!(saved.file_name().unwrap().to_str().unwrap(), "Brief notes v2.DOCX");
        assert_eq!(saved.parent().unwrap().parent().unwrap(), dir.path().join(EXPORTS_DIR).as_path());
        assert_eq!(fs::read(saved).unwrap(), office_bytes());
    }

    #[test]
    fn unicode_names_are_kept() {
        let dir = TestDir::new("export-unicode");
        let out = export_into(dir.path(), "RÃƒÂ©sumÃƒÂ© notes.md", b"# Notes").unwrap();
        assert_eq!(Path::new(&out).file_name().unwrap().to_str().unwrap(), "RÃƒÂ©sumÃƒÂ© notes.md");
    }

    #[test]
    fn repeated_names_get_their_own_folders() {
        let dir = TestDir::new("export-repeat");
        let first = export_into(dir.path(), "notes.md", b"one").unwrap();
        let second = export_into(dir.path(), "notes.md", b"two").unwrap();
        assert_ne!(first, second);
        assert_eq!(fs::read(&first).unwrap(), b"one");
        assert_eq!(fs::read(&second).unwrap(), b"two");
    }

    #[test]
    fn fresh_folders_are_never_reused() {
        let dir = TestDir::new("export-folders");
        let exports = dir.path().join(EXPORTS_DIR);
        fs::create_dir_all(&exports).unwrap();
        let mut seen = std::collections::HashSet::new();
        for _ in 0..20 {
            let folder = create_fresh_folder(&exports).unwrap();
            assert!(folder.is_dir());
            assert!(seen.insert(folder));
        }
    }

    #[test]
    fn length_limit_is_120_characters() {
        assert!(check_name(&format!("{}.txt", "a".repeat(116))).is_ok());
        assert!(check_name(&format!("{}.txt", "a".repeat(117))).is_err());
    }

    #[test]
    fn rejects_unsafe_or_reserved_names_before_creating_anything() {
        let dir = TestDir::new("export-names");
        let names = [
            "", "..", ".hidden.txt", "a/b.txt", r"a\b.txt", "../evil.txt", r"..\evil.txt", "C:evil.txt",
            "notes.txt:stream", "bell\u{7}.txt", "tab\tname.txt", "bad<.txt", "bad>.txt", "bad\".txt",
            "bad|.txt", "bad?.txt", "bad*.txt", "trailing.txt.", "trailing.txt ", " leading.txt",
            "CON.txt", "con.md", "COM1.md", "lpt9.csv", "COMÃ‚Â¹.txt", "nul.json", "CONIN$.txt", "name.",
        ];
        for name in names {
            assert!(check_name(name).is_err(), "accepted {name:?}");
            assert!(export_into(dir.path(), name, b"text").is_err(), "saved {name:?}");
        }
        assert!(!dir.path().join(EXPORTS_DIR).exists());
    }

    #[test]
    fn rejects_executables_scripts_and_unsupported_types() {
        let names = [
            "noextension", "run.exe", "lib.dll", "setup.msi", "script.bat", "script.cmd", "script.com",
            "page.scr", "shortcut.lnk", "script.vbs",
            "macro.docm", "sheet.xlsm", "archive.zip", "photo.png", "name.TXT.exe",
        ];
        for name in names {
            assert!(check_name(name).is_err(), "accepted {name:?}");
        }
    }

    #[test]
    fn accepted_types_are_case_insensitive() {
        assert!(matches!(check_name("Report.DOCX"), Ok(Kind::Office)));
        assert!(matches!(check_name("slides.pptx"), Ok(Kind::Office)));
        assert!(matches!(check_name("data.CSV"), Ok(Kind::Text)));
        assert!(matches!(check_name("solver.py"), Ok(Kind::Text)));
        assert!(matches!(check_name("report.final.md"), Ok(Kind::Text)));
    }

    #[test]
    fn rejects_programs_and_mismatched_contents() {
        let dir = TestDir::new("export-content");
        let mut program = b"MZ".to_vec();
        program.extend_from_slice(&[0; 64]);
        assert!(export_into(dir.path(), "disguised.txt", &program).is_err());
        assert!(export_into(dir.path(), "disguised.docx", &program).is_err());
        assert!(export_into(dir.path(), "plain.docx", b"not a zip package").is_err());
        assert!(export_into(dir.path(), "binary.txt", b"abc\0def").is_err());
        assert!(export_into(dir.path(), "empty.txt", b"").is_err());
        assert!(!dir.path().join(EXPORTS_DIR).exists());
    }

    #[test]
    fn size_cap_is_four_mebibytes() {
        let dir = TestDir::new("export-size");
        let exact = vec![b'a'; MAX_EXPORT_BYTES];
        let saved = export_into(dir.path(), "exact.txt", &exact).unwrap();
        assert_eq!(fs::metadata(&saved).unwrap().len(), MAX_EXPORT_BYTES as u64);
        let over = vec![b'a'; MAX_EXPORT_BYTES + 1];
        assert!(export_into(dir.path(), "over.txt", &over).is_err());
    }

    #[test]
    fn existing_files_are_never_replaced_or_removed() {
        let dir = TestDir::new("export-replace");
        let folder = dir.path().join("folder");
        fs::create_dir_all(&folder).unwrap();
        fs::write(folder.join("keep.txt"), b"old").unwrap();
        assert!(write_new_file(&folder, "keep.txt", b"new").is_err());
        assert_eq!(fs::read(folder.join("keep.txt")).unwrap(), b"old");
    }

    #[test]
    fn packages_get_fixed_names_in_fresh_folders() {
        let dir = TestDir::new("export-package");
        let draft = export_package_into(dir.path(), true, &office_bytes()).unwrap();
        let again = export_package_into(dir.path(), true, &office_bytes()).unwrap();
        let complete = export_package_into(dir.path(), false, &office_bytes()).unwrap();
        assert_ne!(draft, again);
        assert!(draft.ends_with("pantheon-draft-submission.zip"));
        assert!(complete.ends_with("pantheon-submission.zip"));
        assert_eq!(fs::read(&draft).unwrap(), office_bytes());
    }

    #[test]
    fn packages_must_be_bounded_zip_files() {
        let dir = TestDir::new("export-package-bad");
        assert!(export_package_into(dir.path(), true, b"").is_err());
        assert!(export_package_into(dir.path(), true, b"MZ program").is_err());
        let mut large = ZIP_SIGNATURE.to_vec();
        large.resize(MAX_PACKAGE_BYTES + 1, 0);
        assert!(export_package_into(dir.path(), true, &large).is_err());
        assert!(!dir.path().join(EXPORTS_DIR).exists());
    }

    #[test]
    fn exports_path_must_be_a_real_folder() {
        let dir = TestDir::new("export-file");
        fs::write(dir.path().join(EXPORTS_DIR), b"not a folder").unwrap();
        assert!(export_into(dir.path(), "notes.md", b"text").is_err());
    }

    #[cfg(windows)]
    #[test]
    fn reparse_point_export_folder_is_rejected() {
        let dir = TestDir::new("export-junction");
        let target = dir.path().join("elsewhere");
        fs::create_dir_all(&target).unwrap();
        let exports = dir.path().join(EXPORTS_DIR);
        // A junction needs no administrator rights, so this runs on a normal Windows account.
        let status = std::process::Command::new("powershell.exe")
            .args(["-NoProfile", "-NonInteractive", "-Command",
                "$ErrorActionPreference='Stop'; New-Item -ItemType Junction -Path $env:PANTHEON_TEST_LINK -Target $env:PANTHEON_TEST_TARGET | Out-Null"])
            .env("PANTHEON_TEST_LINK", &exports)
            .env("PANTHEON_TEST_TARGET", &target)
            .status()
            .unwrap();
        assert!(status.success(), "could not create the junction for the test");
        assert!(export_into(dir.path(), "notes.md", b"text").is_err());
        assert_eq!(fs::read_dir(&target).unwrap().count(), 0);
    }
}
