//! What the installer carries behind its own program: blocks of files, a list of them, and the
//! installer of WebView2 for computers that lack it. Written by scripts/build-setup.mjs.
//!
//! End of the file: offset and length of the list (u64, little endian), then the mark. A signature of
//! Windows comes behind that, so the end is where the signature starts.
use std::fs::{self, File};
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::Mutex;

use flate2::read::DeflateDecoder;
use flate2::Crc;

pub const MARK: &[u8; 8] = b"RUNEPAK1";

pub struct Block {
    offset: u64,
    packed: u64,
    size: u64,
    crc: u32,
    files: Vec<(PathBuf, u64)>,
}

/// A file an update does not carry, because the installed version has the same one.
pub struct Kept {
    path: PathBuf,
    size: u64,
    crc: u32,
}

pub struct Payload {
    source: PathBuf,
    pub version: String,
    /// The version an update is for. None: everything is here.
    pub base: Option<String>,
    kept: Vec<Kept>,
    pub blocks: Vec<Block>,
    webview: Option<(u64, u64)>,
}

fn bad(what: &str) -> io::Error {
    io::Error::new(
        io::ErrorKind::InvalidData,
        format!("The installer is damaged ({what}). Download it again."),
    )
}

/// Where a program keeps the place of its signature, and that place: 0 when it is not signed.
fn signature(start: &[u8]) -> Option<(usize, u64)> {
    let number = |at: usize, size: usize| {
        let bytes = start.get(at..at.checked_add(size)?)?;
        Some(
            bytes
                .iter()
                .rev()
                .fold(0usize, |n, b| (n << 8) | *b as usize),
        )
    };
    let header = number(0x3c, 4)?;
    if start.get(..2)? != b"MZ" || start.get(header..header.checked_add(4)?)? != b"PE\0\0" {
        return None;
    }
    // The table of places is 16 bytes further down in 64-bit programs. The signature is its fifth.
    let table = match number(header + 24, 2)? {
        0x10b => 96,
        0x20b => 112,
        _ => return None,
    };
    let entry = header + 24 + table + 4 * 8;
    let at = number(entry, 4)? as u64;
    (start.len() >= entry + 8).then_some((entry, at))
}

/// Only plain names below the folder.
fn inside(path: &str) -> io::Result<PathBuf> {
    let path = PathBuf::from(path);
    let plain = path.components().all(|c| matches!(c, Component::Normal(_)));
    if plain && path.components().next().is_some() {
        Ok(path)
    } else {
        Err(bad("a path"))
    }
}

impl Payload {
    /// None when this program carries nothing, as the installed copy that removes Rune.
    pub fn open(source: &Path) -> io::Result<Option<Self>> {
        let mut file = File::open(source)?;
        let mut length = file.metadata()?.len();
        let mut start = Vec::new();
        (&mut file).take(4096).read_to_end(&mut start)?;
        if let Some((_, at)) = signature(&start).filter(|(_, at)| *at > 0) {
            length = length.min(at);
        }
        if length < 24 {
            return Ok(None);
        }
        let mut end = [0u8; 24];
        file.seek(SeekFrom::Start(length - 24))?;
        file.read_exact(&mut end)?;
        if &end[16..] != MARK {
            return Ok(None);
        }
        let number = |at: usize| u64::from_le_bytes(end[at..at + 8].try_into().unwrap());
        let (offset, size) = (number(0), number(8));
        if offset.checked_add(size).is_none_or(|e| e > length) {
            return Err(bad("its list"));
        }
        file.seek(SeekFrom::Start(offset))?;
        let mut list = String::new();
        DeflateDecoder::new(file.take(size))
            .read_to_string(&mut list)
            .map_err(|_| bad("its list"))?;

        let mut made = Payload {
            source: source.into(),
            version: String::new(),
            base: None,
            kept: vec![],
            blocks: vec![],
            webview: None,
        };
        for line in list.lines() {
            let (kind, rest) = line.split_once(' ').ok_or_else(|| bad("a line"))?;
            let numbers = || -> io::Result<Vec<u64>> {
                rest.split(' ')
                    .map(|n| n.parse().map_err(|_| bad("a number")))
                    .collect()
            };
            match kind {
                "V" => made.version = rest.into(),
                "U" => made.base = Some(rest.into()),
                "K" => {
                    let mut parts = rest.splitn(3, ' ');
                    let mut next = || parts.next().ok_or_else(|| bad("a line"));
                    made.kept.push(Kept {
                        size: next()?.parse().map_err(|_| bad("a number"))?,
                        crc: next()?.parse().map_err(|_| bad("a number"))?,
                        path: inside(next()?)?,
                    });
                }
                "W" => match numbers()?[..] {
                    [offset, size] => made.webview = Some((offset, size)),
                    _ => return Err(bad("a line")),
                },
                "B" => match numbers()?[..] {
                    [offset, packed, size, crc] => made.blocks.push(Block {
                        offset,
                        packed,
                        size,
                        crc: crc as u32,
                        files: vec![],
                    }),
                    _ => return Err(bad("a line")),
                },
                "F" => {
                    let (size, path) = rest.split_once(' ').ok_or_else(|| bad("a line"))?;
                    let size = size.parse().map_err(|_| bad("a number"))?;
                    let block = made.blocks.last_mut().ok_or_else(|| bad("a line"))?;
                    block.files.push((inside(path)?, size));
                }
                _ => return Err(bad("a line")),
            }
        }
        if made.base.is_none() && !made.kept.is_empty() {
            return Err(bad("a line"));
        }
        Ok(Some(made))
    }

    /// This program without what it carries, which starts at the first block, and without the place of
    /// a signature that was made for the whole.
    pub fn program(&self) -> io::Result<Vec<u8>> {
        let length = self
            .blocks
            .iter()
            .map(|b| b.offset)
            .min()
            .ok_or_else(|| bad("its list"))?;
        let mut bytes = vec![0; length as usize];
        File::open(&self.source)?.read_exact(&mut bytes)?;
        if let Some((entry, _)) = signature(&bytes) {
            bytes[entry..entry + 8].fill(0);
        }
        Ok(bytes)
    }

    pub fn size(&self) -> u64 {
        self.blocks.iter().map(|b| b.size).sum::<u64>()
            + self.kept.iter().map(|k| k.size).sum::<u64>()
    }

    pub fn files(&self) -> impl Iterator<Item = &Path> {
        self.blocks
            .iter()
            .flat_map(|b| b.files.iter().map(|(p, _)| p.as_path()))
            .chain(self.kept.iter().map(|k| k.path.as_path()))
    }

    /// Writes everything below `folder`, on several cores at once. `done` counts the bytes. What an
    /// update does not carry comes from `installed`, and only if it is exactly what it should be.
    pub fn unpack(&self, folder: &Path, installed: &Path, done: &AtomicU64) -> io::Result<()> {
        let mut folders: Vec<_> = self.files().filter_map(Path::parent).collect();
        folders.sort();
        folders.dedup();
        for f in folders {
            fs::create_dir_all(folder.join(f))?;
        }
        let (next, next_kept) = (AtomicUsize::new(0), AtomicUsize::new(0));
        let failed: Mutex<Option<io::Error>> = Mutex::new(None);
        let workers = std::thread::available_parallelism()
            .map_or(2, |n| n.get())
            .clamp(2, 8);
        std::thread::scope(|scope| {
            for _ in 0..workers {
                scope.spawn(|| {
                    while let Some(kept) = self.kept.get(next_kept.fetch_add(1, Ordering::Relaxed))
                    {
                        if failed.lock().unwrap().is_some() {
                            return;
                        }
                        match self.keep(kept, installed, folder) {
                            Ok(()) => _ = done.fetch_add(kept.size, Ordering::Relaxed),
                            Err(e) => *failed.lock().unwrap() = Some(e),
                        }
                    }
                    while let Some(block) = self.blocks.get(next.fetch_add(1, Ordering::Relaxed)) {
                        if failed.lock().unwrap().is_some() {
                            return;
                        }
                        match self.unpack_block(block, folder) {
                            Ok(()) => _ = done.fetch_add(block.size, Ordering::Relaxed),
                            Err(e) => *failed.lock().unwrap() = Some(e),
                        }
                    }
                });
            }
        });
        failed.into_inner().unwrap().map_or(Ok(()), Err)
    }

    fn keep(&self, kept: &Kept, installed: &Path, folder: &Path) -> io::Result<()> {
        let (from, to) = (installed.join(&kept.path), folder.join(&kept.path));
        let same = fs::read(&from).is_ok_and(|bytes| {
            let mut crc = Crc::new();
            crc.update(&bytes);
            bytes.len() as u64 == kept.size && crc.sum() == kept.crc
        });
        if !same {
            return Err(io::Error::other(format!(
                "This update is for Rune {}, unchanged. Nothing was changed. Update again from \
                 within Rune, or download the whole installer.",
                self.base.as_deref().unwrap_or_default()
            )));
        }
        // A second name for the same file takes no time and no room; not every disk has that.
        fs::hard_link(&from, &to).or_else(|_| fs::copy(&from, &to).map(|_| ()))
    }

    fn unpack_block(&self, block: &Block, folder: &Path) -> io::Result<()> {
        let mut file = File::open(&self.source)?;
        file.seek(SeekFrom::Start(block.offset))?;
        let mut bytes = Vec::with_capacity(block.size as usize);
        // One byte more than expected shows a block that is too long.
        DeflateDecoder::new(file.take(block.packed))
            .take(block.size + 1)
            .read_to_end(&mut bytes)
            .map_err(|_| bad("a block"))?;
        let mut crc = Crc::new();
        crc.update(&bytes);
        let listed: u64 = block.files.iter().map(|f| f.1).sum();
        if bytes.len() as u64 != block.size || listed != block.size || crc.sum() != block.crc {
            return Err(bad("a block"));
        }
        let mut at = 0;
        for (path, size) in &block.files {
            let end = at + *size as usize;
            File::create(folder.join(path))?.write_all(&bytes[at..end])?;
            at = end;
        }
        Ok(())
    }

    pub fn write_webview(&self, to: &Path) -> io::Result<bool> {
        let Some((offset, size)) = self.webview else {
            return Ok(false);
        };
        let mut file = File::open(&self.source)?;
        file.seek(SeekFrom::Start(offset))?;
        let copied = io::copy(&mut file.take(size), &mut File::create(to)?)?;
        if copied == size {
            Ok(true)
        } else {
            Err(bad("WebView2"))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use flate2::{write::DeflateEncoder, Compression};

    fn pack(bytes: &[u8]) -> Vec<u8> {
        let mut e = DeflateEncoder::new(vec![], Compression::best());
        e.write_all(bytes).unwrap();
        e.finish().unwrap()
    }
    /// A made-up installer with one block holding `path` ("one") and "b/two" ("four").
    fn installer(path: &str, harm: bool) -> (tempfile::TempDir, PathBuf) {
        listing(path, harm, "")
    }
    fn listing(path: &str, harm: bool, more: &str) -> (tempfile::TempDir, PathBuf) {
        let raw = b"onefour";
        let mut crc = Crc::new();
        crc.update(raw);
        let mut out = b"program".to_vec();
        let block = pack(raw);
        out.extend(&block);
        let list = format!(
            "V 1.2.3\nB 7 {} 7 {}\nF 3 {path}\nF 4 b/two\n{more}",
            block.len(),
            crc.sum().wrapping_add(harm as u32)
        );
        let list = pack(list.as_bytes());
        let at = out.len() as u64;
        out.extend(&list);
        out.extend(at.to_le_bytes());
        out.extend((list.len() as u64).to_le_bytes());
        out.extend(MARK);
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("setup.exe");
        fs::write(&file, out).unwrap();
        (dir, file)
    }

    #[test]
    fn unpacks_what_was_packed() {
        let (dir, file) = installer("a/one", false);
        let payload = Payload::open(&file).unwrap().unwrap();
        assert_eq!((payload.version.as_str(), payload.size()), ("1.2.3", 7));
        let done = AtomicU64::new(0);
        payload
            .unpack(&dir.path().join("to"), dir.path(), &done)
            .unwrap();
        assert_eq!(fs::read(dir.path().join("to/a/one")).unwrap(), b"one");
        assert_eq!(fs::read(dir.path().join("to/b/two")).unwrap(), b"four");
        assert_eq!(done.into_inner(), 7);
    }

    #[test]
    fn a_signed_installer_still_opens() {
        // The least a program needs for Windows to find its signature.
        let mut program = vec![0u8; 512];
        program[..2].copy_from_slice(b"MZ");
        program[0x3c] = 0x80;
        program[0x80..0x84].copy_from_slice(b"PE\0\0");
        program[0x98..0x9a].copy_from_slice(&0x20bu16.to_le_bytes());
        let entry = 0x98 + 112 + 32;
        let raw = pack(b"one");
        let mut crc = Crc::new();
        crc.update(b"one");
        let list = format!("V 1.2.3\nB 512 {} 3 {}\nF 3 one\n", raw.len(), crc.sum());
        let list = pack(list.as_bytes());
        let mut out = program.clone();
        out.extend(&raw);
        let at = out.len() as u64;
        out.extend(&list);
        out.extend(at.to_le_bytes());
        out.extend((list.len() as u64).to_le_bytes());
        out.extend(MARK);
        let end = out.len() as u32;
        out[entry..entry + 4].copy_from_slice(&end.to_le_bytes());
        out[entry + 4..entry + 8].copy_from_slice(&40u32.to_le_bytes());
        out.extend([7u8; 40]);
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("setup.exe");
        fs::write(&file, out).unwrap();

        let payload = Payload::open(&file).unwrap().unwrap();
        assert_eq!(payload.version, "1.2.3");
        let to = dir.path().join("to");
        payload.unpack(&to, dir.path(), &AtomicU64::new(0)).unwrap();
        assert_eq!(fs::read(to.join("one")).unwrap(), b"one");
        // The copy that removes Rune is not signed, and does not say that it is.
        assert_eq!(payload.program().unwrap(), program);
    }

    #[test]
    fn refuses_damage_and_paths_that_lead_out() {
        let (dir, file) = installer("one", true);
        let payload = Payload::open(&file).unwrap().unwrap();
        assert!(payload
            .unpack(&dir.path().join("to"), dir.path(), &AtomicU64::new(0))
            .is_err());
        for path in ["../one", "C:/one", "/one", "a/../../one"] {
            assert!(Payload::open(&installer(path, false).1).is_err(), "{path}");
        }
    }

    #[test]
    fn an_update_takes_the_rest_from_the_installed_version() {
        let mut crc = Crc::new();
        crc.update(b"kept");
        let more = format!("U 1.2.2\nK 4 {} c/a file\n", crc.sum());
        let (dir, file) = listing("one", false, &more);
        let payload = Payload::open(&file).unwrap().unwrap();
        assert_eq!(
            (payload.base.as_deref(), payload.size()),
            (Some("1.2.2"), 11)
        );
        assert_eq!(payload.files().count(), 3);
        let (old, new) = (dir.path().join("old"), dir.path().join("new"));
        let done = AtomicU64::new(0);
        assert!(payload.unpack(&new, &old, &done).is_err(), "missing");
        fs::create_dir_all(old.join("c")).unwrap();
        fs::write(old.join("c/a file"), b"kept!").unwrap();
        assert!(payload.unpack(&new, &old, &done).is_err(), "changed");
        fs::write(old.join("c/a file"), b"kept").unwrap();
        payload.unpack(&new, &old, &done).unwrap();
        assert_eq!(fs::read(new.join("c/a file")).unwrap(), b"kept");
        // The old version can go without taking the file along.
        fs::remove_file(old.join("c/a file")).unwrap();
        assert_eq!(fs::read(new.join("c/a file")).unwrap(), b"kept");
    }

    #[test]
    fn kept_files_need_a_version_to_come_from() {
        let (_dir, file) = listing("one", false, "K 1 2 x\n");
        assert!(Payload::open(&file).is_err());
    }

    #[test]
    fn a_program_without_payload_says_so() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("x.exe");
        fs::write(&file, [0u8; 100]).unwrap();
        assert!(Payload::open(&file).unwrap().is_none());
    }
}
