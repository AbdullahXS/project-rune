//! `.rune` files handed to the app by the system (double-click, "Open with") on a computer.

use std::{
    fs, io,
    path::{Path, PathBuf},
    sync::Mutex,
};

use crate::device::MAX_OPEN_BYTES;

#[derive(Default)]
pub struct Opened(Mutex<Vec<PathBuf>>);

impl Opened {
    /// Returns true when at least one project file was queued.
    #[cfg(any(windows, test))]
    pub fn queue(&self, args: impl IntoIterator<Item = String>, cwd: &Path) -> bool {
        let named = args.into_iter().filter(|a| !a.starts_with('-'));
        self.add(named.map(|a| cwd.join(a)))
    }

    /// The same for files with a full path.
    pub fn add(&self, files: impl IntoIterator<Item = PathBuf>) -> bool {
        let files: Vec<PathBuf> = files
            .into_iter()
            .filter(|p| is_rune(p) && p.is_file())
            .take(20)
            .collect();
        let any = !files.is_empty();
        self.0.lock().unwrap().extend(files);
        any
    }

    pub fn pop(&self) -> Option<PathBuf> {
        let mut files = self.0.lock().unwrap();
        (!files.is_empty()).then(|| files.remove(0))
    }
}

fn is_rune(path: &Path) -> bool {
    path.extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("rune"))
}

pub fn read_limited(path: &Path) -> io::Result<Vec<u8>> {
    if fs::metadata(path)?.len() > MAX_OPEN_BYTES {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "This file is too large to open",
        ));
    }
    fs::read(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn queues_only_existing_rune_files_in_order() {
        let dir = tempfile::tempdir().unwrap();
        for name in ["a.rune", "B.RUNE", "c.txt"] {
            fs::write(dir.path().join(name), b"x").unwrap();
        }
        let opened = Opened::default();
        let args = ["--flag", "a.rune", "B.RUNE", "c.txt", "missing.rune"].map(String::from);
        assert!(opened.queue(args, dir.path()));
        assert_eq!(opened.pop().unwrap(), dir.path().join("a.rune"));
        assert_eq!(opened.pop().unwrap(), dir.path().join("B.RUNE"));
        assert!(opened.pop().is_none());
        assert!(!opened.queue(["c.txt".to_string()], dir.path()));
    }
}
