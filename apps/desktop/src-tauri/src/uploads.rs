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
        self.write(id, bytes, |file| file.write_all(bytes))
    }

    /// Replaces bytes that are already written; the next piece still goes to the end.
    pub fn write_at(&self, id: u64, at: u64, bytes: &[u8]) -> io::Result<()> {
        // Refused before anything is written, and the upload stays open.
        {
            let mut open = self.open.lock().unwrap();
            let written = open
                .get_mut(&id)
                .ok_or_else(unknown)?
                .file
                .stream_position()?;
            if at
                .checked_add(bytes.len() as u64)
                .is_none_or(|end| end > written)
            {
                return Err(io::Error::new(
                    io::ErrorKind::InvalidInput,
                    "outside what is written",
                ));
            }
        }
        self.write(id, bytes, |file| {
            file.seek(SeekFrom::Start(at))?;
            file.write_all(bytes)?;
            file.seek(SeekFrom::End(0)).map(|_| ())
        })
    }

    /// Empties the temporary file and begins again with `bytes`. What is at the target stays as it
    /// is until `commit`.
    pub fn restart(&self, id: u64, bytes: &[u8]) -> io::Result<()> {
        self.write(id, bytes, |file| {
            file.set_len(0)?;
            file.rewind()?;
            file.write_all(bytes)
        })
    }

    fn write(
        &self,
        id: u64,
        bytes: &[u8],
        put: impl FnOnce(&mut fs::File) -> io::Result<()>,
    ) -> io::Result<()> {
        if bytes.len() > MAX_PIECE_BYTES {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "piece too large",
            ));
        }
        let mut open = self.open.lock().unwrap();
        let upload = open.get_mut(&id).ok_or_else(unknown)?;
        let result = put(&mut upload.file);
        if result.is_err() {
            if let Some(upload) = open.remove(&id) {
                discard(upload);
            }
        }
        result
    }

    /// `target` is for an upload begun without one. Returns where the file is now.
    pub fn commit(&self, id: u64, target: Option<PathBuf>) -> io::Result<PathBuf> {
        let upload = self.open.lock().unwrap().remove(&id).ok_or_else(unknown)?;
        let Some(target) = upload.target.clone().or(target) else {
            discard(upload);
            return Err(io::Error::new(io::ErrorKind::InvalidInput, "no target"));
        };
        let synced = upload.file.sync_all();
        drop(upload.file);
        let result = synced.and_then(|()| place(&upload.temp, &target));
        if result.is_err() {
            let _ = fs::remove_file(&upload.temp);
        }
        result.map(|()| target)
    }

    /// Rune ends. What it was writing lies beside the file the person chose, where nobody would look
    /// for it at the next start.
    pub fn abort_all(&self) {
        for (_, upload) in self.open.lock().unwrap().drain() {
            discard(upload);
        }
    }

    pub fn abort(&self, id: u64) {
        if let Some(upload) = self.open.lock().unwrap().remove(&id) {
            discard(upload);
        }
    }
}

/// Puts the finished file where it belongs. From another folder it may have to be copied: that can be
/// another disk, or one where Rune may write this file and no other.
fn place(temp: &Path, target: &Path) -> io::Result<()> {
    match fs::rename(temp, target) {
        Err(_) if temp.parent() != target.parent() => {
            let mut from = fs::File::open(temp)?;
            // What is there now comes back when the copy fails: half a file would look like a whole one.
            let old = temp.with_extension("old");
            let kept = target.exists();
            if kept {
                fs::copy(target, &old)?;
            }
            let mut to = fs::File::create(target)?;
            let copied = io::copy(&mut from, &mut to).and_then(|_| to.sync_all());
            drop(to);
            let _ = match &copied {
                Ok(()) => fs::remove_file(temp),
                Err(_) if kept => fs::copy(&old, target).map(|_| ()),
                Err(_) => fs::remove_file(target),
            };
            let _ = fs::remove_file(old);
            copied
        }
        result => result,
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
    fn written_bytes_can_be_replaced_and_the_file_goes_on_at_its_end() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("film.mp4");
        let uploads = Uploads::default();
        let id = uploads.begin(dir.path(), None).unwrap();
        uploads.append(id, b"size0000film").unwrap();
        uploads.write_at(id, 4, b"1234").unwrap();
        uploads.append(id, b"-more").unwrap();
        // Up to the last byte, and nothing at the very end.
        uploads.write_at(id, 13, b"MORE").unwrap();
        uploads.write_at(id, 17, b"").unwrap();
        for (at, bytes) in [(14, &b"MORE"[..]), (17, b"x"), (18, b""), (u64::MAX, b"x")] {
            let refused = uploads.write_at(id, at, bytes).unwrap_err();
            assert_eq!(refused.kind(), io::ErrorKind::InvalidInput, "{at}");
        }
        // Saying no leaves the upload as it was.
        uploads.append(id, b"!").unwrap();
        assert!(uploads.write_at(id + 1, 0, b"x").is_err());
        let large = vec![0; MAX_PIECE_BYTES + 1];
        assert!(uploads.append(id, &large[..]).is_err());
        assert!(uploads.write_at(id, 0, &large[..]).is_err());
        uploads.commit(id, Some(target.clone())).unwrap();
        assert_eq!(fs::read(&target).unwrap(), b"size1234film-MORE!");
        assert!(uploads.write_at(id, 0, b"x").is_err());
    }

    #[test]
    fn a_file_begun_again_holds_only_the_second_one() {
        let (made, chosen) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        for dir in [chosen.path(), made.path()] {
            let target = chosen.path().join("film.mp4");
            fs::write(&target, b"the film of last week").unwrap();
            let uploads = Uploads::default();
            let id = uploads.begin(dir, Some(target.clone())).unwrap();
            uploads.append(id, b"a long first film").unwrap();
            uploads.restart(id, b"sec").unwrap();
            // What is written counts from the new start.
            assert!(uploads.write_at(id, 3, b"x").is_err());
            uploads.append(id, b"ond").unwrap();
            uploads.write_at(id, 0, b"S").unwrap();
            assert_eq!(fs::read(&target).unwrap(), b"the film of last week");
            uploads.commit(id, None).unwrap();
            assert_eq!(fs::read(&target).unwrap(), b"Second");
            assert!(uploads.restart(id, b"x").is_err());
        }

        let uploads = Uploads::default();
        let id = uploads.begin(made.path(), None).unwrap();
        uploads.append(id, b"gone").unwrap();
        uploads.restart(id, b"").unwrap();
        let empty = made.path().join("empty");
        uploads.commit(id, Some(empty.clone())).unwrap();
        assert_eq!(fs::read(empty).unwrap(), b"");
    }

    #[test]
    fn a_file_made_elsewhere_replaces_its_target() {
        let (made, chosen) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let target = chosen.path().join("a.bin");
        fs::write(&target, b"an older and longer file").unwrap();
        let uploads = Uploads::default();
        let id = uploads.begin(made.path(), Some(target.clone())).unwrap();
        uploads.append(id, b"new").unwrap();
        assert_eq!(uploads.commit(id, None).unwrap(), target);
        assert_eq!(fs::read(&target).unwrap(), b"new");
        assert_eq!((entries(made.path()), entries(chosen.path())), (0, 1));
    }

    #[test]
    fn aborted_and_abandoned_uploads_leave_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let uploads = Uploads::default();
        let id = uploads.begin(dir.path(), None).unwrap();
        uploads.append(id, b"x").unwrap();
        uploads.abort(id);
        assert_eq!(entries(dir.path()), 0);
        for _ in 0..2 {
            uploads.begin(dir.path(), None).unwrap();
        }
        uploads.abort_all();
        assert_eq!(entries(dir.path()), 0);
        uploads.begin(dir.path(), None).unwrap();
        remove_abandoned(dir.path());
        assert_eq!(entries(dir.path()), 0);
    }
}
