use std::{
    collections::BTreeMap,
    fmt,
    path::Path,
    sync::{Mutex, MutexGuard},
    time::Duration,
};

use rusqlite::{params, Connection, ErrorCode, OpenFlags, TransactionBehavior};
use serde::{de::IgnoredAny, Serialize};

pub const MAX_SNAPSHOT_BYTES: usize = 32 * 1024 * 1024;
const SCHEMA_VERSION: i64 = 1;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StorageError {
    Empty,
    Malformed,
    TooLarge,
    Stale,
    Busy,
    DiskFull,
    Corrupt,
    NewerSchema,
    Unavailable,
}

impl fmt::Display for StorageError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Self::Empty => "The workspace was not saved because it was empty. (code: empty-snapshot)",
            Self::Malformed => "The workspace was not saved because its data was not valid. (code: malformed-snapshot)",
            Self::TooLarge => "The workspace was not saved because it is too large. (code: snapshot-too-large)",
            Self::Stale => "The workspace was changed in another CourseworkAgent window, so this save was not applied. Reload to continue. (code: stale-revision)",
            Self::Busy => "Another CourseworkAgent window is using the workspace. Try again in a moment. (code: storage-busy)",
            Self::DiskFull => "Drive D: is full, so the workspace could not be saved. (code: disk-full)",
            Self::Corrupt => "The workspace file on drive D: is damaged or is not a CourseworkAgent workspace. It was left unchanged. (code: storage-corrupt)",
            Self::NewerSchema => "The workspace file on drive D: was created by a newer version of CourseworkAgent. (code: storage-newer-version)",
            Self::Unavailable => "The workspace file on drive D: could not be read or written. (code: storage-unavailable)",
        })
    }
}

impl From<rusqlite::Error> for StorageError {
    fn from(err: rusqlite::Error) -> Self {
        match err {
            rusqlite::Error::SqliteFailure(failure, _) => match failure.code {
                ErrorCode::DatabaseBusy | ErrorCode::DatabaseLocked => Self::Busy,
                ErrorCode::DiskFull => Self::DiskFull,
                ErrorCode::NotADatabase | ErrorCode::DatabaseCorrupt => Self::Corrupt,
                _ => Self::Unavailable,
            },
            _ => Self::Unavailable,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadedWorkspace {
    pub snapshot: Option<String>,
    pub revision: i64,
    pub path: String,
    pub has_backup: bool,
}

/// Whole-workspace snapshot store: one row holding the current snapshot, the
/// previous one as a backup and a revision used for compare-and-swap saves.
pub struct Storage {
    conn: Mutex<Connection>,
    path: String,
}

impl Storage {
    pub fn open(path: &Path) -> Result<Self, StorageError> {
        let mut conn = Connection::open_with_flags(
            path,
            OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_CREATE | OpenFlags::SQLITE_OPEN_NO_MUTEX,
        )?;
        conn.busy_timeout(Duration::from_secs(5))?;
        let mode: String = conn.query_row("PRAGMA journal_mode = DELETE", [], |row| row.get(0))?;
        if !mode.eq_ignore_ascii_case("delete") {
            return Err(StorageError::Unavailable);
        }
        conn.execute_batch("PRAGMA secure_delete = ON; PRAGMA temp_store = MEMORY; PRAGMA synchronous = FULL;")?;

        let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let version: i64 = tx.query_row("PRAGMA user_version", [], |row| row.get(0))?;
        if version > SCHEMA_VERSION {
            return Err(StorageError::NewerSchema);
        }
        if version == 0 {
            tx.execute_batch(
                "CREATE TABLE IF NOT EXISTS workspace (
                     id INTEGER PRIMARY KEY CHECK (id = 1),
                     revision INTEGER NOT NULL,
                     snapshot TEXT,
                     backup TEXT
                 );
                 INSERT OR IGNORE INTO workspace (id, revision) VALUES (1, 0);
                 PRAGMA user_version = 1;",
            )?;
        }
        tx.commit()?;

        Ok(Self { conn: Mutex::new(conn), path: path.to_string_lossy().into_owned() })
    }

    pub fn load(&self) -> Result<LoadedWorkspace, StorageError> {
        let (snapshot, revision, has_backup) = self.lock().query_row(
            "SELECT snapshot, revision, backup IS NOT NULL FROM workspace WHERE id = 1",
            [],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )?;
        Ok(LoadedWorkspace { snapshot, revision, path: self.path.clone(), has_backup })
    }

    pub fn load_backup(&self) -> Result<Option<String>, StorageError> {
        Ok(self.lock().query_row("SELECT backup FROM workspace WHERE id = 1", [], |row| row.get(0))?)
    }

    /// Replaces the snapshot if `expected_revision` is still current and
    /// returns the new revision. The replaced snapshot becomes the backup,
    /// unless `purge` is set, in which case no earlier snapshot is kept.
    pub fn save(&self, snapshot: &str, expected_revision: i64, purge: bool) -> Result<i64, StorageError> {
        validate(snapshot)?;
        let mut conn = self.lock();
        let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let changed = tx.execute(
            "UPDATE workspace
             SET backup = CASE WHEN ?1 THEN NULL ELSE snapshot END,
                 snapshot = ?2,
                 revision = revision + 1
             WHERE id = 1 AND revision = ?3",
            params![purge, snapshot, expected_revision],
        )?;
        if changed != 1 {
            return Err(StorageError::Stale);
        }
        let revision = tx.query_row("SELECT revision FROM workspace WHERE id = 1", [], |row| row.get(0))?;
        tx.commit()?;
        Ok(revision)
    }

    fn lock(&self) -> MutexGuard<'_, Connection> {
        self.conn.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

fn validate(snapshot: &str) -> Result<(), StorageError> {
    if snapshot.len() > MAX_SNAPSHOT_BYTES {
        return Err(StorageError::TooLarge);
    }
    if snapshot.trim().is_empty() {
        return Err(StorageError::Empty);
    }
    match serde_json::from_str::<BTreeMap<String, IgnoredAny>>(snapshot) {
        Ok(object) if object.is_empty() => Err(StorageError::Empty),
        Ok(_) => Ok(()),
        Err(_) => Err(StorageError::Malformed),
    }
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;
    use crate::paths::test_support::TestDir;

    const FIRST: &str = r#"{"projects":[{"id":"p1","title":"First"}]}"#;
    const SECOND: &str = r#"{"projects":[{"id":"p1","title":"Second"}]}"#;
    const THIRD: &str = r#"{"projects":[]}"#;

    fn contains(haystack: &[u8], needle: &[u8]) -> bool {
        haystack.windows(needle.len()).any(|window| window == needle)
    }

    #[test]
    fn new_workspace_is_empty_at_revision_zero() {
        let dir = TestDir::new("storage-new");
        let db = dir.path().join("workspace.sqlite3");
        let storage = Storage::open(&db).unwrap();
        let loaded = storage.load().unwrap();
        assert_eq!(loaded.snapshot, None);
        assert_eq!(loaded.revision, 0);
        assert!(!loaded.has_backup);
        assert_eq!(loaded.path, db.to_string_lossy());
        assert_eq!(storage.load_backup().unwrap(), None);
    }

    #[test]
    fn load_result_matches_the_ui_contract() {
        let dir = TestDir::new("storage-contract");
        let storage = Storage::open(&dir.path().join("workspace.sqlite3")).unwrap();
        storage.save(FIRST, 0, false).unwrap();
        let value = serde_json::to_value(storage.load().unwrap()).unwrap();
        let object = value.as_object().unwrap();
        assert_eq!(object.len(), 4);
        assert_eq!(object["snapshot"], FIRST);
        assert_eq!(object["revision"], 1);
        assert!(object["path"].is_string());
        assert_eq!(object["hasBackup"], false);
    }

    #[test]
    fn snapshot_persists_across_reopen() {
        let dir = TestDir::new("storage-reopen");
        let db = dir.path().join("workspace.sqlite3");
        {
            let storage = Storage::open(&db).unwrap();
            assert_eq!(storage.save(FIRST, 0, false).unwrap(), 1);
            assert_eq!(storage.save(SECOND, 1, false).unwrap(), 2);
        }
        let storage = Storage::open(&db).unwrap();
        let loaded = storage.load().unwrap();
        assert_eq!(loaded.snapshot.as_deref(), Some(SECOND));
        assert_eq!(loaded.revision, 2);
        assert!(loaded.has_backup);
        assert_eq!(storage.load_backup().unwrap().as_deref(), Some(FIRST));
    }

    #[test]
    fn stale_revision_is_rejected_across_instances() {
        let dir = TestDir::new("storage-stale");
        let db = dir.path().join("workspace.sqlite3");
        let first_app = Storage::open(&db).unwrap();
        let second_app = Storage::open(&db).unwrap();

        assert_eq!(first_app.save(FIRST, 0, false).unwrap(), 1);
        assert_eq!(second_app.save(SECOND, 0, false), Err(StorageError::Stale));
        assert_eq!(second_app.save(SECOND, 5, false), Err(StorageError::Stale));
        assert_eq!(second_app.save(SECOND, -1, false), Err(StorageError::Stale));

        let seen = second_app.load().unwrap();
        assert_eq!(seen.snapshot.as_deref(), Some(FIRST));
        assert_eq!(seen.revision, 1);
        assert!(!seen.has_backup);

        assert_eq!(second_app.save(SECOND, seen.revision, false).unwrap(), 2);
        assert_eq!(first_app.save(THIRD, 1, false), Err(StorageError::Stale));
        assert_eq!(first_app.load().unwrap().snapshot.as_deref(), Some(SECOND));
        assert_eq!(first_app.load_backup().unwrap().as_deref(), Some(FIRST));
    }

    #[test]
    fn backup_holds_only_the_previous_snapshot() {
        let dir = TestDir::new("storage-backup");
        let storage = Storage::open(&dir.path().join("workspace.sqlite3")).unwrap();
        storage.save(FIRST, 0, false).unwrap();
        assert_eq!(storage.load_backup().unwrap(), None);
        storage.save(SECOND, 1, false).unwrap();
        assert_eq!(storage.load_backup().unwrap().as_deref(), Some(FIRST));
        storage.save(THIRD, 2, false).unwrap();
        assert_eq!(storage.load_backup().unwrap().as_deref(), Some(SECOND));
        assert!(storage.load().unwrap().has_backup);
    }

    #[test]
    fn purge_discards_backup_and_deleted_content() {
        let dir = TestDir::new("storage-purge");
        let db = dir.path().join("workspace.sqlite3");
        let marker = "PURGE-ME-7f3a9c41";
        let older = format!(r#"{{"projects":[{{"notes":"{}"}}]}}"#, format!("older {marker} ").repeat(2000));
        let deleted = format!(r#"{{"projects":[{{"notes":"{}"}}]}}"#, format!("deleted {marker} ").repeat(2000));
        {
            let storage = Storage::open(&db).unwrap();
            storage.save(&older, 0, false).unwrap();
            storage.save(&deleted, 1, false).unwrap();
            assert!(storage.load().unwrap().has_backup);

            assert_eq!(storage.save(THIRD, 2, true).unwrap(), 3);
            let loaded = storage.load().unwrap();
            assert_eq!(loaded.snapshot.as_deref(), Some(THIRD));
            assert!(!loaded.has_backup);
            assert_eq!(storage.load_backup().unwrap(), None);

            assert_eq!(storage.save(SECOND, 3, false).unwrap(), 4);
            assert_eq!(storage.load_backup().unwrap().as_deref(), Some(THIRD));
        }
        for entry in fs::read_dir(dir.path()).unwrap() {
            let file = entry.unwrap().path();
            assert!(
                !contains(&fs::read(&file).unwrap(), marker.as_bytes()),
                "purged content is still present in {}",
                file.display()
            );
        }
    }

    #[test]
    fn stale_purge_keeps_the_backup() {
        let dir = TestDir::new("storage-stale-purge");
        let storage = Storage::open(&dir.path().join("workspace.sqlite3")).unwrap();
        storage.save(FIRST, 0, false).unwrap();
        storage.save(SECOND, 1, false).unwrap();
        assert_eq!(storage.save(THIRD, 1, true), Err(StorageError::Stale));
        assert_eq!(storage.load().unwrap().snapshot.as_deref(), Some(SECOND));
        assert_eq!(storage.load_backup().unwrap().as_deref(), Some(FIRST));
    }

    #[test]
    fn invalid_snapshots_are_rejected_without_loss() {
        let dir = TestDir::new("storage-invalid");
        let storage = Storage::open(&dir.path().join("workspace.sqlite3")).unwrap();
        storage.save(FIRST, 0, false).unwrap();
        storage.save(SECOND, 1, false).unwrap();

        let oversized = format!(r#"{{"blob":"{}"}}"#, "x".repeat(MAX_SNAPSHOT_BYTES));
        let cases = [
            ("", StorageError::Empty),
            (" \n\t", StorageError::Empty),
            ("{}", StorageError::Empty),
            ("not json", StorageError::Malformed),
            (r#"{"projects":["#, StorageError::Malformed),
            (r#"{"projects":[]} trailing"#, StorageError::Malformed),
            ("[1,2,3]", StorageError::Malformed),
            (r#""text""#, StorageError::Malformed),
            ("null", StorageError::Malformed),
            ("42", StorageError::Malformed),
            (oversized.as_str(), StorageError::TooLarge),
        ];
        for (snapshot, expected) in cases {
            for purge in [false, true] {
                assert_eq!(storage.save(snapshot, 2, purge), Err(expected));
            }
        }

        let loaded = storage.load().unwrap();
        assert_eq!(loaded.snapshot.as_deref(), Some(SECOND));
        assert_eq!(loaded.revision, 2);
        assert_eq!(storage.load_backup().unwrap().as_deref(), Some(FIRST));
    }

    #[test]
    fn errors_never_echo_workspace_content() {
        let dir = TestDir::new("storage-errors");
        let storage = Storage::open(&dir.path().join("workspace.sqlite3")).unwrap();
        let secret = "SECRET-ESSAY-TEXT";
        let malformed = storage.save(&format!(r#"{{"essay":"{secret}"#), 0, false).unwrap_err();
        let stale = storage.save(&format!(r#"{{"essay":"{secret}"}}"#), 9, false).unwrap_err();
        for error in [malformed, stale] {
            let message = error.to_string();
            assert!(!message.contains(secret));
            assert!(message.contains("(code: "));
        }
    }

    #[test]
    fn uses_rollback_journal_and_secure_delete() {
        let dir = TestDir::new("storage-pragmas");
        let db = dir.path().join("workspace.sqlite3");
        let storage = Storage::open(&db).unwrap();
        storage.save(FIRST, 0, false).unwrap();
        {
            let conn = storage.lock();
            let mode: String = conn.query_row("PRAGMA journal_mode", [], |row| row.get(0)).unwrap();
            assert_eq!(mode.to_lowercase(), "delete");
            let secure: i64 = conn.query_row("PRAGMA secure_delete", [], |row| row.get(0)).unwrap();
            assert_eq!(secure, 1);
            let tables: i64 = conn
                .query_row("SELECT count(*) FROM sqlite_master WHERE type = 'table'", [], |row| row.get(0))
                .unwrap();
            assert_eq!(tables, 1);
        }
        let names: Vec<String> = fs::read_dir(dir.path())
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        assert_eq!(names, ["workspace.sqlite3"]);
    }

    #[test]
    fn foreign_file_is_reported_and_left_untouched() {
        let dir = TestDir::new("storage-foreign");
        let db = dir.path().join("workspace.sqlite3");
        let garbage = b"this is definitely not a sqlite database file, just some text".repeat(40);
        fs::write(&db, &garbage).unwrap();
        assert_eq!(Storage::open(&db).err(), Some(StorageError::Corrupt));
        assert_eq!(fs::read(&db).unwrap(), garbage);
    }
}
