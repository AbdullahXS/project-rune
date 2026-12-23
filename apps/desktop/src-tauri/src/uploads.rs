//! Files too large for one message: written in pieces to a temporary file beside the target,
//! then renamed into place, so a crash leaves the old file, the new one, or a temporary.

use std::{
    collections::HashMap,
    fs, io,
    io::{Read, Seek, SeekFrom, Write},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicU64, Ordering},
        Mutex,
    },
};

/// Longest piece read or written at once.
pub const MAX_PIECE_BYTES: usize = 16 * 1024 * 1024;

const PREFIX: &str = ".rune-upload-";

struct Upload {
    file: fs::File,
    temp: PathBuf,
    /// Where `commit` puts it; for stored media the key is only known then.
    target: Option<PathBuf>,
}

#[derive(Default)]
pub struct Uploads {
    next: AtomicU64,
    open: Mutex<HashMap<u64, Upload>>,
}

fn unknown() -> io::Error {
    io::Error::new(io::ErrorKind::NotFound, "unknown upload")
}

impl Uploads {
    pub fn begin(&self, dir: &Path, target: Option<PathBuf>) -> io::Result<u64> {
        fs::create_dir_all(dir)?;
        let id = self.next.fetch_add(1, Ordering::Relaxed) + 1;
        let temp = dir.join(format!("{PREFIX}{}-{id}.tmp", std::process::id()));
        let file = fs::File::create(&temp)?;
        let upload = Upload { file, temp, target };
        self.open.lock().unwrap().insert(id, upload);
        Ok(id)
    }

    /// A failed write drops the upload and its temporary file.
    pub fn append(&self, id: u64, bytes: &[u8]) -> io::Result<()> {
        if bytes.len() > MAX_PIECE_BYTES {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "piece too large",
            ));
        }
        let mut open = self.open.lock().unwrap();
        let upload = open.get_mut(&id).ok_or_else(unknown)?;
        let result = upload.file.write_all(bytes);
        if result.is_err() {
            if let Some(upload) = open.remove(&id) {
                discard(upload);
            }
        }
        result
    }

    /// `target` is for an upload begun without one.
    pub fn commit(&self, id: u64, target: Option<PathBuf>) -> io::Result<()> {
        let upload = self.open.lock().unwrap().remove(&id).ok_or_else(unknown)?;
        let Some(target) = upload.target.clone().or(target) else {
            discard(upload);
            return Err(io::Error::new(io::ErrorKind::InvalidInput, "no target"));
        };
        let synced = upload.file.sync_all();
        drop(upload.file);
        let result = synced.and_then(|()| fs::rename(&upload.temp, target));
        if result.is_err() {
            let _ = fs::remove_file(&upload.temp);
        }
        result
    }

    pub fn abort(&self, id: u64) {
        if let Some(upload) = self.open.lock().unwrap().remove(&id) {
            discard(upload);
        }
    }
}

fn discard(upload: Upload) {
    drop(upload.file);
    let _ = fs::remove_file(upload.temp);
}

/// What an earlier run was still writing when it ended.
pub fn remove_abandoned(dir: &Path) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        if entry.file_name().to_string_lossy().starts_with(PREFIX) {
            let _ = fs::remove_file(entry.path());
        }
    }
}

/// Up to `length` bytes from `offset`; shorter at the end of the file.
pub fn read_range(path: &Path, offset: u64, length: usize) -> io::Result<Vec<u8>> {
    let mut file = fs::File::open(path)?;
    file.seek(SeekFrom::Start(offset))?;
    let mut out = Vec::new();
    file.take(length.min(MAX_PIECE_BYTES) as u64)
        .read_to_end(&mut out)?;
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entries(dir: &Path) -> usize {
        fs::read_dir(dir).unwrap().count()
    }

    #[test]
    fn pieces_arrive_in_order_and_appear_only_on_commit() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("a.bin");
        let uploads = Uploads::default();
        let id = uploads.begin(dir.path(), None).unwrap();
        uploads.append(id, b"one").unwrap();
        uploads.append(id, b"two").unwrap();
        assert!(!target.exists());
        uploads.commit(id, Some(target.clone())).unwrap();
        assert_eq!(fs::read(&target).unwrap(), b"onetwo");
        assert_eq!(entries(dir.path()), 1);
        assert_eq!(read_range(&target, 2, 3).unwrap(), b"etw");
        assert_eq!(read_range(&target, 4, 100).unwrap(), b"wo");
        assert!(uploads.append(id, b"x").is_err());
    }

    #[test]
    fn aborted_and_abandoned_uploads_leave_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let uploads = Uploads::default();
        let id = uploads.begin(dir.path(), None).unwrap();
        uploads.append(id, b"x").unwrap();
        uploads.abort(id);
        assert_eq!(entries(dir.path()), 0);
        uploads.begin(dir.path(), None).unwrap();
        remove_abandoned(dir.path());
        assert_eq!(entries(dir.path()), 0);
    }
}
