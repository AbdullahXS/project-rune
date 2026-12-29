//! Local persistence: one file per record under the app data folder, written atomically.
//! Collections and keys are allow-listed, so the web layer can never name a path.

use std::{
    fs, io,
    io::Write,
    path::{Path, PathBuf},
    sync::atomic::{AtomicU64, Ordering},
};

pub const COLLECTIONS: [&str; 10] = [
    "documents",
    "history",
    "versions",
    "summaries",
    "kits",
    "blobs",
    "settings",
    "backups",
    "media",
    "records",
];
pub const MAX_RECORD_BYTES: usize = 64 * 1024 * 1024;

static TEMP_SEQ: AtomicU64 = AtomicU64::new(0);

pub struct Store {
    root: PathBuf,
}

fn invalid(message: &str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidInput, message)
}

/// NTFS ignores case, and ids are case-sensitive, so upper-case letters are escaped as `=x`.
fn encode(key: &str) -> io::Result<String> {
    if key.is_empty() || key.len() > 100 {
        return Err(invalid("bad key"));
    }
    let mut out = String::with_capacity(key.len() * 2);
    for c in key.chars() {
        match c {
            'a'..='z' | '0'..='9' | '_' | '-' => out.push(c),
            'A'..='Z' => {
                out.push('=');
                out.push(c.to_ascii_lowercase());
            }
            _ => return Err(invalid("bad key")),
        }
    }
    Ok(out)
}

fn decode(name: &str) -> Option<String> {
    let mut out = String::new();
    let mut chars = name.chars();
    while let Some(c) = chars.next() {
        out.push(if c == '=' {
            chars.next()?.to_ascii_uppercase()
        } else {
            c
        });
    }
    Some(out)
}

impl Store {
    pub fn new(root: PathBuf) -> Self {
        Self { root }
    }

    pub fn dir(&self, collection: &str) -> io::Result<PathBuf> {
        if !COLLECTIONS.contains(&collection) {
            return Err(invalid("unknown collection"));
        }
        Ok(self.root.join(collection))
    }

    pub fn path(&self, collection: &str, key: &str) -> io::Result<PathBuf> {
        // The suffix also keeps reserved Windows names such as `con` or `nul` from being used.
        Ok(self
            .dir(collection)?
            .join(format!("r-{}.bin", encode(key)?)))
    }

    pub fn get(&self, collection: &str, key: &str) -> io::Result<Option<Vec<u8>>> {
        match fs::read(self.path(collection, key)?) {
            Ok(bytes) => Ok(Some(bytes)),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(e),
        }
    }

    pub fn put(&self, collection: &str, key: &str, bytes: &[u8]) -> io::Result<()> {
        if bytes.len() > MAX_RECORD_BYTES {
            return Err(invalid("record too large"));
        }
        write_atomic(&self.path(collection, key)?, bytes)
    }

    pub fn delete(&self, collection: &str, key: &str) -> io::Result<()> {
        match fs::remove_file(self.path(collection, key)?) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e),
            _ => Ok(()),
        }
    }

    pub fn keys(&self, collection: &str) -> io::Result<Vec<String>> {
        let entries = match fs::read_dir(self.dir(collection)?) {
            Ok(entries) => entries,
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(vec![]),
            Err(e) => return Err(e),
        };
        let mut keys = vec![];
        for entry in entries {
            let name = entry?.file_name().to_string_lossy().into_owned();
            if let Some(key) = name
                .strip_prefix("r-")
                .and_then(|n| n.strip_suffix(".bin"))
                .and_then(decode)
            {
                keys.push(key);
            }
        }
        keys.sort();
        Ok(keys)
    }
}

/// Write beside the target, flush to disk, then rename: a crash leaves the old or the new file.
pub fn write_atomic(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let dir = path.parent().ok_or_else(|| invalid("no parent folder"))?;
    fs::create_dir_all(dir)?;
    let temp = dir.join(format!(
        ".rune-{}-{}.tmp",
        std::process::id(),
        TEMP_SEQ.fetch_add(1, Ordering::Relaxed)
    ));
    let result = (|| {
        let mut file = fs::File::create(&temp)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        drop(file);
        fs::rename(&temp, path)
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temp);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    fn store() -> (tempfile::TempDir, Store) {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::new(dir.path().join("data"));
        (dir, store)
    }

    #[test]
    fn round_trips_overwrites_lists_and_deletes() {
        let (_dir, s) = store();
        assert_eq!(s.get("documents", "d_abc").unwrap(), None);
        assert!(s.keys("documents").unwrap().is_empty());
        s.put("documents", "d_abc", b"one").unwrap();
        s.put("documents", "d_abc", b"two").unwrap();
        assert_eq!(s.get("documents", "d_abc").unwrap().unwrap(), b"two");
        assert_eq!(s.keys("documents").unwrap(), ["d_abc"]);
        s.delete("documents", "d_abc").unwrap();
        s.delete("documents", "d_abc").unwrap();
        assert!(s.keys("documents").unwrap().is_empty());
    }

    #[test]
    fn a_record_is_named_by_its_collection_and_a_hash() {
        let (_dir, s) = store();
        // The longest name records.ts makes: 30, `_` and 64.
        let key = format!("{}_{}", "a".repeat(30), "f".repeat(64));
        s.put("records", &key, b"{}").unwrap();
        assert_eq!(s.keys("records").unwrap(), [key]);
    }

    #[test]
    fn ids_differing_only_in_case_do_not_collide() {
        let (_dir, s) = store();
        s.put("documents", "d_Abc", b"upper").unwrap();
        s.put("documents", "d_abc", b"lower").unwrap();
        assert_eq!(s.get("documents", "d_Abc").unwrap().unwrap(), b"upper");
        assert_eq!(s.keys("documents").unwrap(), ["d_Abc", "d_abc"]);
    }

    #[test]
    fn rejects_paths_and_unknown_collections() {
        let (_dir, s) = store();
        for key in [
            "", "..", "../x", "a/b", "a\\b", "C:x", "a.b", "a=b", "é", "x\0",
        ] {
            assert!(s.put("documents", key, b"x").is_err(), "{key:?}");
            assert!(s.get("documents", key).is_err(), "{key:?}");
        }
        assert!(s.put("documents", &"a".repeat(101), b"x").is_err());
        assert!(s.keys("../documents").is_err());
    }

    #[test]
    fn reserved_windows_names_are_plain_keys() {
        let (_dir, s) = store();
        s.put("settings", "nul", b"x").unwrap();
        assert_eq!(s.get("settings", "nul").unwrap().unwrap(), b"x");
    }

    #[test]
    fn failed_write_keeps_the_old_file_and_leaves_no_temp() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("taken");
        fs::create_dir(&target).unwrap();
        assert!(write_atomic(&target, b"x").is_err());
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }
}
