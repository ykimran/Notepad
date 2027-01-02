use fs2::FileExt;
use rusqlite::{params, Connection, OptionalExtension};
use std::{fs::{self, File, OpenOptions}, path::Path, sync::Mutex};

pub struct Storage {
    db: Mutex<Connection>,
    // Prevent two processes using the same notebook from overwriting each other's state.
    _instance_lock: File,
}

impl Storage {
    pub fn open(dir: &Path) -> Result<Self, String> {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        let lock = OpenOptions::new().read(true).write(true).create(true).truncate(false)
            .open(dir.join("notepad.lock")).map_err(|e| e.to_string())?;
        FileExt::try_lock_exclusive(&lock)
            .map_err(|_| "Another Notepad window has this notebook open.".to_string())?;
        let db = Connection::open(dir.join("notes.sqlite3")).map_err(|e| e.to_string())?;
        db.busy_timeout(std::time::Duration::from_secs(5)).map_err(|e| e.to_string())?;
        db.execute_batch("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
          CREATE TABLE IF NOT EXISTS notebook (id INTEGER PRIMARY KEY CHECK (id=1), state TEXT NOT NULL);")
            .map_err(|e| e.to_string())?;
        Ok(Self { db: Mutex::new(db), _instance_lock: lock })
    }
    pub fn read(&self) -> Result<Option<String>, String> {
        self.db.lock().map_err(|_| "Storage unavailable".to_string())?
            .query_row("SELECT state FROM notebook WHERE id=1", [], |r| r.get(0))
            .optional().map_err(|e| e.to_string())
    }
    pub fn write(&self, state: String) -> Result<(), String> {
        let value: serde_json::Value = serde_json::from_str(&state).map_err(|_| "Invalid notebook data".to_string())?;
        if value["schema"].as_u64() != Some(1) || !value["records"].is_object()
            || !value["prefs"].is_object() || !value["device"].is_string() {
            return Err("Invalid notebook data".into());
        }
        self.db.lock().map_err(|_| "Storage unavailable".to_string())?
            .execute("INSERT INTO notebook(id,state) VALUES(1,?1)
              ON CONFLICT(id) DO UPDATE SET state=excluded.state", params![state])
            .map_err(|e| e.to_string())?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn sqlite_roundtrip_and_invalid_snapshot() {
        let dir = std::env::temp_dir().join(format!("notepad-db-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let store = Storage::open(&dir).unwrap();
        assert!(store.read().unwrap().is_none());
        let data = r#"{"schema":1,"device":"test","records":{},"prefs":{}}"#.to_string();
        store.write(data.clone()).unwrap();
        assert!(store.write("{}".into()).is_err());
        assert!(Storage::open(&dir).is_err());
        drop(store);
        let reopened = Storage::open(&dir).unwrap();
        assert_eq!(reopened.read().unwrap(), Some(data));
        drop(reopened);
        fs::remove_dir_all(dir).unwrap();
    }
}
