//! Data-quality audit of an imported table, run by the Windows PowerShell that
//! ships in System32. The script is fixed at build time and file text only
//! reaches it through stdin.

use serde::{Deserialize, Serialize};
use std::{
    io::{Read, Write},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::mpsc,
    thread,
    time::{Duration, Instant},
};

const SCRIPT: &str = include_str!("table-audit.ps1");
const VERSION_SCRIPT: &str = "$PSVersionTable.PSVersion.ToString()";
const MAX_INPUT: usize = 1024 * 1024;
const MAX_STDOUT: usize = 64 * 1024;
const MAX_STDERR: usize = 4 * 1024;
const VERSION_TIMEOUT: Duration = Duration::from_secs(20);
const AUDIT_TIMEOUT: Duration = Duration::from_secs(45);

#[derive(Debug, Serialize)]
pub struct Failure {
    /// unavailable, rejected, timeout, exit or output
    kind: &'static str,
    message: String,
    details: String,
}

fn failure(kind: &'static str, message: impl Into<String>, details: impl Into<String>) -> Failure {
    Failure { kind, message: message.into(), details: details.into() }
}

#[derive(Serialize)]
pub struct Runtime {
    path: String,
    version: String,
}

#[derive(Debug, Deserialize, Serialize)]
pub struct Issue {
    record: u64,
    line: u64,
    message: String,
}

#[derive(Debug, Deserialize, Serialize)]
pub struct EmptyCells {
    column: u64,
    name: String,
    count: u64,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    runtime_version: String,
    parsed: bool,
    rows: u64,
    columns: u64,
    column_names: Vec<String>,
    empty_cells: Vec<EmptyCells>,
    blank_lines: u64,
    issue_count: u64,
    issues: Vec<Issue>,
    #[serde(default)]
    filename: String,
    #[serde(default)]
    duration_ms: u64,
}

#[cfg(windows)]
fn system_directory() -> Option<PathBuf> {
    use std::os::windows::ffi::OsStringExt;
    #[link(name = "kernel32")]
    extern "system" {
        fn GetSystemDirectoryW(buffer: *mut u16, size: u32) -> u32;
    }
    let mut buffer = [0u16; 260];
    // Asked from Windows itself so that PATH and environment variables cannot redirect it.
    let length = unsafe { GetSystemDirectoryW(buffer.as_mut_ptr(), buffer.len() as u32) } as usize;
    (length > 0 && length < buffer.len()).then(|| std::ffi::OsString::from_wide(&buffer[..length]).into())
}

#[cfg(not(windows))]
fn system_directory() -> Option<PathBuf> {
    None
}

fn powershell() -> Result<PathBuf, Failure> {
    let path = system_directory().map(|dir| dir.join(r"WindowsPowerShell\v1.0\powershell.exe"));
    match path {
        Some(path) if path.is_file() => Ok(path),
        _ => Err(failure("unavailable", "Windows PowerShell was not found in System32.", "")),
    }
}

/// Reads to the end so the child never blocks, keeping at most `limit` bytes.
fn drain(mut pipe: impl Read + Send + 'static, limit: usize) -> mpsc::Receiver<(Vec<u8>, bool)> {
    let (send, receive) = mpsc::channel();
    thread::spawn(move || {
        let (mut kept, mut over, mut chunk) = (Vec::new(), false, [0u8; 4096]);
        while let Ok(read @ 1..) = pipe.read(&mut chunk) {
            let room = read.min(limit - kept.len());
            kept.extend_from_slice(&chunk[..room]);
            over |= room < read;
        }
        let _ = send.send((kept, over));
    });
    receive
}

fn run(program: &Path, script: &str, input: Vec<u8>, timeout: Duration) -> Result<Vec<u8>, Failure> {
    let home = program.parent().unwrap_or(program);
    let mut command = Command::new(program);
    command
        .args(["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", script])
        .current_dir(home)
        // Do not inherit module paths from whatever launched the app.
        .env("PSModulePath", home.join("Modules"))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    let mut child = command
        .spawn()
        .map_err(|err| failure("unavailable", "Windows PowerShell could not be started.", err.to_string()))?;
    let deadline = Instant::now() + timeout;
    let (Some(mut stdin), Some(stdout), Some(stderr)) = (child.stdin.take(), child.stdout.take(), child.stderr.take()) else {
        let _ = child.kill();
        let _ = child.wait();
        return Err(failure("unavailable", "Windows PowerShell could not be connected.", ""));
    };
    // A child that exits early closes the pipe; its exit status is what gets reported.
    thread::spawn(move || {
        let _ = stdin.write_all(&input);
    });
    let (stdout, stderr) = (drain(stdout, MAX_STDOUT), drain(stderr, MAX_STDERR));

    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if Instant::now() < deadline => thread::sleep(Duration::from_millis(25)),
            waited => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(match waited {
                    Ok(_) => failure("timeout", format!("Stopped after {} seconds without a result.", timeout.as_secs()), ""),
                    Err(err) => failure("exit", "Windows PowerShell could not be monitored.", err.to_string()),
                });
            }
        }
    };
    let receive = |pipe: mpsc::Receiver<(Vec<u8>, bool)>| {
        pipe.recv_timeout(Duration::from_secs(2))
            .map_err(|_| failure("output", "The output of Windows PowerShell could not be read.", ""))
    };
    let ((out, over), (err, _)) = (receive(stdout)?, receive(stderr)?);
    if !status.success() {
        let code = status.code().map_or_else(|| "unknown".to_string(), |code| code.to_string());
        return Err(failure(
            "exit",
            format!("Windows PowerShell exited with code {code}."),
            String::from_utf8_lossy(&err).trim(),
        ));
    }
    if over {
        return Err(failure("output", "The result was larger than the 64 KB limit.", ""));
    }
    Ok(out)
}

fn discover() -> Result<Runtime, Failure> {
    let path = powershell()?;
    let out = run(&path, VERSION_SCRIPT, Vec::new(), VERSION_TIMEOUT)?;
    let version = String::from_utf8_lossy(&out).trim().to_string();
    if version.is_empty() || !version.bytes().all(|b| b.is_ascii_digit() || b == b'.') {
        return Err(failure("unavailable", "Windows PowerShell did not report a version.", ""));
    }
    Ok(Runtime { path: path.display().to_string(), version })
}

fn audit(filename: String, content: &str) -> Result<Report, Failure> {
    let extension = Path::new(&filename).extension().and_then(|e| e.to_str()).map(str::to_ascii_lowercase);
    let mode = match extension.as_deref() {
        Some("csv") => "csv",
        Some("tsv") => "tsv",
        _ => return Err(failure("rejected", "Choose a CSV or TSV file.", "")),
    };
    if content.len() > MAX_INPUT {
        return Err(failure("rejected", "The file is larger than the 1 MB audit limit.", ""));
    }
    let path = powershell()?;
    let input = [mode.as_bytes(), b"\n", content.as_bytes()].concat();
    let started = Instant::now();
    let out = run(&path, SCRIPT, input, AUDIT_TIMEOUT)?;
    let mut report: Report = serde_json::from_slice(&out)
        .map_err(|err| failure("output", "The audit returned an unreadable result.", err.to_string()))?;
    report.filename = filename;
    report.duration_ms = started.elapsed().as_millis() as u64;
    Ok(report)
}

/// Process work runs on a blocking thread so the window stays responsive.
async fn blocking<T: Send + 'static>(work: impl FnOnce() -> Result<T, Failure> + Send + 'static) -> Result<T, Failure> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|err| failure("exit", "The audit task stopped unexpectedly.", err.to_string()))?
}

#[tauri::command]
pub async fn audit_runtime() -> Result<Runtime, Failure> {
    blocking(discover).await
}

#[tauri::command]
pub async fn run_table_audit(filename: String, content: String) -> Result<Report, Failure> {
    blocking(move || audit(filename, &content)).await
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    fn check(filename: &str, content: &str) -> Report {
        audit(filename.into(), content).unwrap()
    }

    #[test]
    fn discovers_windows_powershell_in_system32() {
        let runtime = discover().unwrap();
        assert!(runtime.path.to_ascii_lowercase().ends_with(r"system32\windowspowershell\v1.0\powershell.exe"));
        assert!(runtime.version.starts_with("5."));
    }

    #[test]
    fn quoted_delimiters_newlines_and_unicode_stay_in_one_field() {
        let report = check("marks.CSV", "name,note\r\n\"Zo\u{eb}, A\",\"said \"\"hi\"\"\r\nthen left\"\r\n\"\"\"q\"\"\",\"\"\r\n");
        assert!(report.parsed);
        assert_eq!((report.rows, report.columns, report.issue_count), (2, 2, 0));
        assert_eq!(report.column_names, ["name", "note"]);
        assert_eq!((report.empty_cells[0].column, report.empty_cells[0].count), (2, 1));
        assert!(report.runtime_version.starts_with("5."));
        assert_eq!(report.filename, "marks.CSV");
    }

    #[test]
    fn reports_record_and_line_of_each_problem() {
        let report = check("a.tsv", "id\tid\t\n\"x\ny\"\t2\t3\n\n4\t5\n6\t7\"\t8\n\"9\"0\t1\t2");
        let found: Vec<_> = report.issues.iter().map(|i| (i.record, i.line)).collect();
        assert_eq!(found, [(1, 1), (1, 1), (3, 5), (4, 6), (5, 7)]);
        assert_eq!((report.rows, report.columns, report.blank_lines, report.issue_count), (4, 3, 1, 5));
    }

    #[test]
    fn unclosed_quotes_and_empty_files_fail() {
        let report = check("a.csv", "a,b\n1,2\n\"open,3\n4,5\n");
        assert!(!report.parsed);
        assert_eq!((report.issues[0].record, report.issues[0].line, report.rows), (3, 3, 1));
        let report = check("a.csv", "");
        assert_eq!((report.issue_count, report.columns), (1, 0));
    }

    #[test]
    fn document_text_is_never_executed() {
        let report = check("a.csv", "$(throw 'ran'),b\n'; exit 7 #,`n\n");
        assert_eq!((report.rows, report.issue_count), (1, 0));
        assert_eq!(report.column_names[0], "$(throw 'ran')");
    }

    #[test]
    fn issue_list_is_capped_but_counted() {
        let report = check("a.csv", &format!("a,b\n{}", "1\n".repeat(500)));
        assert_eq!((report.issue_count, report.issues.len()), (500, 20));
    }

    #[test]
    fn a_full_size_file_finishes_within_the_limit() {
        let content = format!("a,b,c,d\n{}", "1,2,3,4\n".repeat((MAX_INPUT - 8) / 8));
        let report = check("big.csv", &content);
        println!("1 MB audit took {} ms", report.duration_ms);
        assert_eq!(report.issue_count, 0);
    }

    #[test]
    fn rejects_other_types_and_oversized_input() {
        assert_eq!(audit("a.ps1".into(), "a").unwrap_err().kind, "rejected");
        assert_eq!(audit("a.csv".into(), &"a".repeat(MAX_INPUT + 1)).unwrap_err().kind, "rejected");
    }

    #[test]
    fn runner_reports_missing_program_timeout_exit_and_output_limit() {
        let missing = run(Path::new(r"C:\missing\powershell.exe"), "", Vec::new(), VERSION_TIMEOUT);
        assert_eq!(missing.unwrap_err().kind, "unavailable");
        let shell = powershell().unwrap();
        let slow = run(&shell, "Start-Sleep -Seconds 30", Vec::new(), Duration::from_secs(1));
        assert_eq!(slow.unwrap_err().kind, "timeout");
        let failed = run(&shell, "[Console]::Error.WriteLine('boom'); exit 3", Vec::new(), VERSION_TIMEOUT).unwrap_err();
        assert_eq!((failed.kind, failed.details.as_str()), ("exit", "boom"));
        let noisy = run(&shell, "'x' * 100000", Vec::new(), VERSION_TIMEOUT);
        assert_eq!(noisy.unwrap_err().kind, "output");
    }

    #[test]
    fn bundled_script_survives_command_line_quoting() {
        assert!(!SCRIPT.contains('"'));
    }
}
