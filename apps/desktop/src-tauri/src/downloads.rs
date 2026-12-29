//! Large files a person chooses to add, such as content packs. A page may not fetch them (their server
//! does not allow other sites), so it is done here: only from the addresses below, checked against the
//! size and SHA-256 the page got with the app, kept whole or not at all. What is inside a file is not
//! this module's business.
//!
//! A download survives pauses, dropped connections and power cuts. It is hashed as it arrives, and its
//! length is noted each time the disk has confirmed it: after a crash Windows may leave a file of the
//! right length with zeros at its end, and only what follows the last note is fetched again.
use std::{
    collections::{HashMap, HashSet},
    fs,
    io::{self, Read, Write},
    path::{Path, PathBuf},
    sync::Mutex,
    time::{Duration, Instant, SystemTime},
};

use reqwest::{header, redirect, Client, StatusCode, Url};
use sha2::{Digest, Sha256};
use tauri::{ipc::Channel, ipc::Response, State};
use tokio::task::AbortHandle;

use crate::uploads::read_range;

const MB: u64 = 1024 * 1024;

/// One kind of file: where it comes from, and the folder of its name it is kept in.
struct Shelf {
    name: &'static str,
    /// What every address must begin with.
    address: &'static str,
    /// Where that really is; only another place in the copy the checks build.
    from: &'static str,
    /// Hosts that server may send us on to.
    hops: &'static [&'static str],
    most: u64,
}

const RELEASES: &str = "https://github.com/AbdullahXS/project-rune/releases/download/";

/// Decided when Rune is built, and only for a build under another name (build-check.mjs): nothing on a
/// person's computer can turn it on.
const FROM: &str = match (
    option_env!("RUNE_APP_ID"),
    option_env!("RUNE_DOWNLOADS_FROM"),
) {
    (Some(_), Some(from)) => from,
    _ => RELEASES,
};

const HOPS: &[&str] = &[
    "release-assets.githubusercontent.com",
    "objects.githubusercontent.com",
];

const SHELVES: [Shelf; 2] = [
    Shelf {
        name: "packs",
        address: RELEASES,
        from: FROM,
        hops: HOPS,
        most: 400 * MB,
    },
    // The AI models of packages/local-ai/src/models.ts.
    Shelf {
        name: "models",
        address: RELEASES,
        from: FROM,
        hops: HOPS,
        most: 150 * MB,
    },
];

/// Left free on the disk, so that the system and the projects can still write.
const SPARE: u64 = 200 * MB;
const NOTE_EVERY: u64 = 16 * MB;
/// Attempts in a row that bring nothing new.
const TRIES: u32 = 5;
const FORGOTTEN: Duration = Duration::from_secs(30 * 24 * 60 * 60);

type Result<T> = std::result::Result<T, String>;

fn text(error: impl std::fmt::Display) -> String {
    error.to_string()
}

fn disk(error: io::Error) -> String {
    if error.kind() == io::ErrorKind::StorageFull {
        no_space()
    } else {
        text(error)
    }
}

fn no_space() -> String {
    "There is not enough free space on this device to store this file.".into()
}

fn is_hash(key: &str) -> bool {
    key.len() == 64 && key.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

impl Shelf {
    fn named(name: &str) -> Result<&'static Shelf> {
        SHELVES
            .iter()
            .find(|shelf| shelf.name == name)
            .ok_or_else(|| "unknown shelf".into())
    }

    /// The address to fetch, if it is one of this shelf's: plain folder and file names after the start.
    fn locate(&self, address: &str) -> Result<Url> {
        let plain = |part: &str| {
            part.starts_with(|c: char| c.is_ascii_alphanumeric())
                && part
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || "._-".contains(c))
        };
        let rest = address
            .strip_prefix(self.address)
            .filter(|rest| rest.split('/').all(plain))
            .ok_or("This address is not one Rune downloads from")?;
        Url::parse(&format!("{}{rest}", self.from)).map_err(text)
    }

    fn may_visit(&self, url: &Url) -> bool {
        url.as_str().starts_with(self.from)
            || (url.scheme() == "https"
                && url.port().is_none()
                && url.username().is_empty()
                && url.host_str().is_some_and(|host| self.hops.contains(&host)))
    }

    fn client(&'static self) -> Result<Client> {
        crate::net::client()
            .user_agent("Rune")
            .connect_timeout(Duration::from_secs(20))
            // Between two pieces, not for the whole file.
            .read_timeout(Duration::from_secs(30))
            .redirect(redirect::Policy::custom(|attempt| {
                if attempt.previous().len() > 5 || !self.may_visit(attempt.url()) {
                    attempt.error("The download leads to another server")
                } else {
                    attempt.follow()
                }
            }))
            .build()
            .map_err(text)
    }
}

/// The unfinished file and the note of how much of it is safely on the disk.
struct Part {
    file: fs::File,
    note: PathBuf,
    hash: Sha256,
    have: u64,
    noted: u64,
}

impl Part {
    /// Takes up what an earlier attempt left, hashing it again on the way.
    fn open(path: &Path, bytes: u64) -> io::Result<Self> {
        let note = path.with_extension("note");
        let mut file = fs::OpenOptions::new()
            .create(true)
            .truncate(false)
            .read(true)
            .write(true)
            .open(path)?;
        let noted = fs::read_to_string(&note)
            .ok()
            .and_then(|n| n.parse().ok())
            .unwrap_or(0u64);
        let sound = noted.min(file.metadata()?.len());
        let have = if sound > bytes { 0 } else { sound };
        file.set_len(have)?;
        let mut hash = Sha256::new();
        let mut piece = vec![0; MB as usize];
        loop {
            let n = file.read(&mut piece)?;
            if n == 0 {
                break;
            }
            hash.update(&piece[..n]);
        }
        Ok(Self {
            file,
            note,
            hash,
            have,
            noted: have,
        })
    }

    fn write(&mut self, bytes: &[u8]) -> io::Result<()> {
        self.file.write_all(bytes)?;
        self.hash.update(bytes);
        self.have += bytes.len() as u64;
        if self.have - self.noted >= NOTE_EVERY {
            self.confirm()?;
        }
        Ok(())
    }

    fn confirm(&mut self) -> io::Result<()> {
        self.file.sync_data()?;
        fs::write(&self.note, self.have.to_string())?;
        self.noted = self.have;
        Ok(())
    }
}

/// A pause drops the download wherever it is, so this is where it is made safe.
impl Drop for Part {
    fn drop(&mut self) {
        if self.have != self.noted {
            let _ = self.confirm();
        }
    }
}

enum Fault {
    /// Trying again would not help.
    Lasting(String),
    Passing(String, Option<Duration>),
}

struct Job {
    client: Client,
    address: Url,
    part: PathBuf,
    sha256: String,
    bytes: u64,
    /// The first pause between attempts; each next one is twice as long.
    pause: Duration,
}

impl Job {
    async fn run(self, say: impl Fn(u64)) -> Result<()> {
        let (path, bytes) = (self.part.clone(), self.bytes);
        let mut part = tauri::async_runtime::spawn_blocking(move || Part::open(&path, bytes))
            .await
            .map_err(text)?
            .map_err(disk)?;
        if free_space(&self.part).is_some_and(|free| free < bytes - part.have + SPARE) {
            return Err(no_space());
        }
        say(part.have);
        let mut failed = 0;
        while part.have < bytes {
            let before = part.have;
            let (why, wait) = match self.receive(&mut part, &say).await {
                Ok(()) => ("The connection ended early".into(), None),
                Err(Fault::Passing(why, wait)) => (why, wait),
                Err(Fault::Lasting(why)) => return Err(why),
            };
            if part.have == bytes {
                break;
            }
            failed = if part.have > before { 1 } else { failed + 1 };
            if failed >= TRIES {
                return Err(why);
            }
            tokio::time::sleep(wait.unwrap_or(self.pause * 2u32.pow(failed - 1))).await;
        }
        part.confirm().map_err(disk)?;
        let found: String = part
            .hash
            .clone()
            .finalize()
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect();
        drop(part);
        if found != self.sha256 {
            forget(&self.part);
            return Err("The downloaded file is damaged. Download it again.".into());
        }
        Ok(())
    }

    /// One answer of the server, from where the file ends.
    async fn receive(&self, part: &mut Part, say: &impl Fn(u64)) -> std::result::Result<(), Fault> {
        let passing = |e: reqwest::Error| {
            if e.is_redirect() {
                Fault::Lasting("The download leads to another server".into())
            } else {
                Fault::Passing("The server could not be reached".into(), None)
            }
        };
        let lasting = |e: io::Error| Fault::Lasting(disk(e));
        let mut request = self.client.get(self.address.clone());
        if part.have > 0 {
            request = request.header(header::RANGE, format!("bytes={}-", part.have));
        }
        let mut answer = request.send().await.map_err(passing)?;
        let status = answer.status();
        // A server that ignores the range sends everything again: what is there already is passed over.
        let mut skip = match status {
            StatusCode::PARTIAL_CONTENT => {
                let expected = format!("bytes {}-{}/{}", part.have, self.bytes - 1, self.bytes);
                let range = answer.headers().get(header::CONTENT_RANGE);
                if range.is_none_or(|r| r.as_bytes() != expected.as_bytes()) {
                    return Err(Fault::Lasting(
                        "The file on the server is another one".into(),
                    ));
                }
                0
            }
            StatusCode::OK => {
                if answer.content_length().is_some_and(|n| n != self.bytes) {
                    return Err(Fault::Lasting(
                        "The file on the server is another one".into(),
                    ));
                }
                part.have
            }
            s if s.is_server_error()
                || s == StatusCode::TOO_MANY_REQUESTS
                || s == StatusCode::REQUEST_TIMEOUT =>
            {
                let wait = answer
                    .headers()
                    .get(header::RETRY_AFTER)
                    .and_then(|v| v.to_str().ok()?.parse().ok())
                    .map(|s: u64| Duration::from_secs(s.min(60)));
                return Err(Fault::Passing(
                    "The server is busy. Try again later.".into(),
                    wait,
                ));
            }
            s => {
                return Err(Fault::Lasting(format!(
                    "The server answered with an error ({s})"
                )))
            }
        };
        let mut said = Instant::now();
        while let Some(piece) = answer.chunk().await.map_err(passing)? {
            let from = skip.min(piece.len() as u64) as usize;
            skip -= from as u64;
            let piece = &piece[from..];
            if part.have + piece.len() as u64 > self.bytes {
                return Err(Fault::Lasting(
                    "The file on the server is another one".into(),
                ));
            }
            part.write(piece).map_err(lasting)?;
            if said.elapsed() > Duration::from_millis(100) || part.have == self.bytes {
                say(part.have);
                said = Instant::now();
            }
        }
        Ok(())
    }
}

#[cfg(windows)]
fn free_space(path: &Path) -> Option<u64> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
    let folder: Vec<u16> = path
        .parent()?
        .as_os_str()
        .encode_wide()
        .chain([0])
        .collect();
    let mut free = 0u64;
    // SAFETY: the path ends in a zero, and `free` outlives the call; the other two may be null.
    let done = unsafe {
        GetDiskFreeSpaceExW(
            folder.as_ptr(),
            &mut free,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
        )
    };
    (done != 0).then_some(free)
}

#[cfg(unix)]
fn free_space(path: &Path) -> Option<u64> {
    use std::{ffi::CString, mem::MaybeUninit, os::unix::ffi::OsStrExt};
    let folder = CString::new(path.parent()?.as_os_str().as_bytes()).ok()?;
    let mut found = MaybeUninit::<libc::statvfs>::uninit();
    // SAFETY: the path ends in a zero, and `found` is read only when the call says it was filled in.
    let found = unsafe {
        if libc::statvfs(folder.as_ptr(), found.as_mut_ptr()) != 0 {
            return None;
        }
        found.assume_init()
    };
    // Their sizes differ from one system to another.
    #[allow(clippy::unnecessary_cast)]
    Some((found.f_bavail as u64).saturating_mul(found.f_frsize as u64))
}

fn forget(part: &Path) {
    let _ = fs::remove_file(part);
    let _ = fs::remove_file(part.with_extension("note"));
}

pub struct Downloads {
    root: PathBuf,
    running: Mutex<HashMap<String, AbortHandle>>,
    /// Files whose hash was right, waiting for the page to look inside.
    checked: Mutex<HashSet<String>>,
}

#[derive(serde::Serialize)]
pub struct Stored {
    sha256: String,
    bytes: u64,
    whole: bool,
}

impl Downloads {
    pub fn new(root: PathBuf) -> Self {
        Self {
            root,
            running: Mutex::default(),
            checked: Mutex::default(),
        }
    }

    /// Unfinished files nobody came back for.
    pub fn tidy(&self) {
        let old = |path: &Path| {
            let changed = fs::metadata(path).and_then(|m| m.modified()).ok()?;
            Some(SystemTime::now().duration_since(changed).ok()? > FORGOTTEN)
        };
        for shelf in &SHELVES {
            for entry in fs::read_dir(self.root.join(shelf.name))
                .into_iter()
                .flatten()
                .flatten()
            {
                let path = entry.path();
                if path.extension().is_some_and(|e| e == "part") && old(&path) == Some(true) {
                    forget(&path);
                }
            }
        }
    }

    /// The finished and the unfinished file. The hash is the only name the page can give.
    fn paths(&self, shelf: &str, sha256: &str) -> Result<(PathBuf, PathBuf)> {
        let folder = self.root.join(Shelf::named(shelf)?.name);
        if !is_hash(sha256) {
            return Err("bad key".into());
        }
        let whole = folder.join(format!("{sha256}.bin"));
        let part = whole.with_extension("part");
        Ok((whole, part))
    }

    /// What may be read: a kept file, or one that waits to be kept.
    fn readable(&self, shelf: &str, sha256: &str) -> Result<Option<PathBuf>> {
        let (whole, part) = self.paths(shelf, sha256)?;
        if whole.exists() {
            return Ok(Some(whole));
        }
        Ok(self
            .checked
            .lock()
            .unwrap()
            .contains(sha256)
            .then_some(part))
    }
}

/// True once the file is complete and checked; false when it was stopped.
#[tauri::command]
pub async fn download_fetch(
    downloads: State<'_, Downloads>,
    shelf: String,
    address: String,
    sha256: String,
    bytes: u64,
    progress: Channel<u64>,
) -> Result<bool> {
    let from = Shelf::named(&shelf)?;
    if bytes == 0 || bytes > from.most {
        return Err("bad size".into());
    }
    let (_, part) = downloads.paths(&shelf, &sha256)?;
    let job = Job {
        client: from.client()?,
        address: from.locate(&address)?,
        sha256: sha256.clone(),
        bytes,
        pause: Duration::from_secs(1),
        part,
    };
    fs::create_dir_all(job.part.parent().ok_or("no folder")?).map_err(disk)?;
    let task = {
        let mut running = downloads.running.lock().unwrap();
        if running.contains_key(&sha256) {
            return Err("This file is being downloaded already".into());
        }
        let task = tauri::async_runtime::spawn(job.run(move |have| {
            let _ = progress.send(have);
        }));
        running.insert(sha256.clone(), task.inner().abort_handle());
        task
    };
    let done = task.await;
    downloads.running.lock().unwrap().remove(&sha256);
    match done {
        Ok(result) => {
            result?;
            downloads.checked.lock().unwrap().insert(sha256);
            Ok(true)
        }
        Err(tauri::Error::JoinError(e)) if e.is_cancelled() => Ok(false),
        Err(e) => Err(text(e)),
    }
}

#[tauri::command]
pub fn download_stop(downloads: State<'_, Downloads>, sha256: String) {
    if let Some(task) = downloads.running.lock().unwrap().get(&sha256) {
        task.abort();
    }
}

#[tauri::command(async)]
pub fn download_list(downloads: State<'_, Downloads>, shelf: String) -> Result<Vec<Stored>> {
    let folder = downloads.root.join(Shelf::named(&shelf)?.name);
    let mut found = vec![];
    for entry in fs::read_dir(folder).into_iter().flatten().flatten() {
        let path = entry.path();
        let whole = match path.extension().and_then(|e| e.to_str()) {
            Some("bin") => true,
            Some("part") => false,
            _ => continue,
        };
        let name = path.file_stem().unwrap_or_default().to_string_lossy();
        if let (true, Ok(about)) = (is_hash(&name), entry.metadata()) {
            found.push(Stored {
                sha256: name.into_owned(),
                bytes: about.len(),
                whole,
            });
        }
    }
    Ok(found)
}

#[tauri::command(async)]
pub fn download_read(
    downloads: State<'_, Downloads>,
    shelf: String,
    sha256: String,
    offset: u64,
    length: usize,
) -> Result<Response> {
    let path = downloads.readable(&shelf, &sha256)?.ok_or("not there")?;
    read_range(&path, offset, length)
        .map(Response::new)
        .map_err(disk)
}

/// The page has looked inside and wants the file: from now on it counts as there.
#[tauri::command(async)]
pub fn download_keep(downloads: State<'_, Downloads>, shelf: String, sha256: String) -> Result<()> {
    let (whole, part) = downloads.paths(&shelf, &sha256)?;
    if !downloads.checked.lock().unwrap().remove(&sha256) {
        return Err("This file was not checked".into());
    }
    fs::rename(&part, whole).map_err(disk)?;
    forget(&part);
    Ok(())
}

/// Removes a file, finished or not.
#[tauri::command(async)]
pub fn download_remove(
    downloads: State<'_, Downloads>,
    shelf: String,
    sha256: String,
) -> Result<()> {
    let (whole, part) = downloads.paths(&shelf, &sha256)?;
    if downloads.running.lock().unwrap().contains_key(&sha256) {
        return Err("This file is being downloaded".into());
    }
    downloads.checked.lock().unwrap().remove(&sha256);
    forget(&part);
    match fs::remove_file(whole) {
        Err(e) if e.kind() != io::ErrorKind::NotFound => Err(disk(e)),
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        io::{BufRead, BufReader},
        net::TcpListener,
        sync::{
            atomic::{AtomicU64, Ordering},
            Arc,
        },
        thread,
    };

    /// How the test server treats one request.
    #[derive(Clone, Copy)]
    enum Way {
        Whole,
        /// Breaks off after so many bytes.
        Cut(u64),
        Busy,
        IgnoresRange,
        Elsewhere,
    }

    struct Server {
        at: String,
        sent: Arc<AtomicU64>,
    }

    /// Answers requests in the given ways, the last of them for ever.
    fn serve(body: Vec<u8>, ways: Vec<Way>) -> Server {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let at = format!("http://{}/", listener.local_addr().unwrap());
        let sent = Arc::new(AtomicU64::new(0));
        let count = sent.clone();
        thread::spawn(move || {
            for (n, stream) in listener.incoming().enumerate() {
                let mut stream = stream.unwrap();
                let mut from = 0usize;
                for line in BufReader::new(stream.try_clone().unwrap()).lines() {
                    let line = line.unwrap().to_lowercase();
                    if let Some(range) = line.strip_prefix("range: bytes=") {
                        from = range.trim_end_matches('-').parse().unwrap();
                    }
                    if line.is_empty() {
                        break;
                    }
                }
                let way = ways[n.min(ways.len() - 1)];
                let total = body.len();
                if let Way::IgnoresRange = way {
                    from = 0;
                }
                let head = match way {
                    Way::Busy => "503 Busy\r\nretry-after: 0\r\ncontent-length: 0".into(),
                    Way::Elsewhere => {
                        "302 Found\r\nlocation: http://localhost:1/x\r\ncontent-length: 0".into()
                    }
                    _ if from > 0 => format!(
                        "206 Partial\r\ncontent-range: bytes {from}-{}/{total}\r\ncontent-length: {}",
                        total - 1,
                        total - from
                    ),
                    _ => format!("200 OK\r\ncontent-length: {total}"),
                };
                let _ = write!(stream, "HTTP/1.1 {head}\r\nconnection: close\r\n\r\n");
                let end = match way {
                    Way::Busy | Way::Elsewhere => from,
                    Way::Cut(n) => total.min(from + n as usize),
                    _ => total,
                };
                if stream.write_all(&body[from..end]).is_ok() {
                    count.fetch_add((end - from) as u64, Ordering::SeqCst);
                }
            }
        });
        Server { at, sent }
    }

    fn body(mb: usize) -> Vec<u8> {
        (0..mb * MB as usize)
            .map(|i| (i * 31 + i / 977) as u8)
            .collect()
    }

    fn job(server: &Server, folder: &Path, body: &[u8]) -> Job {
        let shelf: &'static Shelf = Box::leak(Box::new(Shelf {
            name: "test",
            address: RELEASES,
            from: Box::leak(server.at.clone().into_boxed_str()),
            hops: &[],
            most: MB,
        }));
        let sha256 = Sha256::digest(body)
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect();
        Job {
            client: shelf.client().unwrap(),
            address: shelf.locate(&format!("{RELEASES}packs/a.bin")).unwrap(),
            part: folder.join("a.part"),
            sha256,
            bytes: body.len() as u64,
            pause: Duration::from_millis(1),
        }
    }

    fn run(job: Job) -> Result<()> {
        tauri::async_runtime::block_on(job.run(|_| {}))
    }

    #[test]
    fn only_rune_releases_are_fetched() {
        let shelf = Shelf::named("packs").unwrap();
        assert!(shelf
            .locate(&format!("{RELEASES}packs/a-1.0.0.runepack"))
            .is_ok());
        for bad in [
            "https://example.com/a",
            "https://github.com/AbdullahXS/project-rune/releases/download",
            &format!("{RELEASES}../../../../other/x"),
            &format!("{RELEASES}a/%2e%2e/b"),
            &format!("{RELEASES}a//b"),
            &format!("{RELEASES}a?b"),
            RELEASES,
        ] {
            assert!(shelf.locate(bad).is_err(), "{bad}");
        }
        let visit = |url: &str| shelf.may_visit(&Url::parse(url).unwrap());
        assert!(visit("https://release-assets.githubusercontent.com/x?y=z"));
        assert!(!visit("http://release-assets.githubusercontent.com/x"));
        assert!(!visit("https://release-assets.githubusercontent.com:444/x"));
        assert!(!visit("https://github.com/other/thing"));
        assert!(Shelf::named("../packs").is_err());
    }

    #[test]
    fn every_ai_model_has_a_place_on_its_shelf() {
        let shelf = Shelf::named("models").unwrap();
        let list = include_str!("../../../../packages/local-ai/src/models.ts");
        let after = |start: &str| -> Vec<String> {
            list.lines()
                .filter_map(|line| line.trim().strip_prefix(start))
                .map(|rest| rest.trim_matches(|c| c == '"' || c == ',').to_string())
                .collect()
        };
        let files: Vec<_> = after("name: \"")
            .into_iter()
            .filter(|name| name.contains('.'))
            .collect();
        let sizes = after("bytes: ");
        assert!(
            files.len() > 5 && files.len() == sizes.len() - 1,
            "{files:?}"
        );
        for file in files {
            let address = format!("{RELEASES}models-1/{file}");
            assert!(shelf.locate(&address).is_ok(), "{file}");
        }
        // The first is the type's own line.
        for size in &sizes[1..] {
            assert!(size.parse::<u64>().unwrap() <= shelf.most, "{size}");
        }
        for sha256 in &after("sha256: \"")[..] {
            assert!(is_hash(sha256), "{sha256}");
        }
        // Each shelf keeps to its own folder.
        let downloads = Downloads::new("x".into());
        let key = "a".repeat(64);
        assert_ne!(
            downloads.paths("models", &key).unwrap(),
            downloads.paths("packs", &key).unwrap()
        );
    }

    #[test]
    fn a_broken_connection_is_taken_up_where_it_ended() {
        let folder = tempfile::tempdir().unwrap();
        let body = body(3);
        let ways = vec![Way::Cut(MB), Way::Busy, Way::Cut(MB), Way::Whole];
        let server = serve(body.clone(), ways);
        run(job(&server, folder.path(), &body)).unwrap();
        assert_eq!(fs::read(folder.path().join("a.part")).unwrap(), body);
        assert_eq!(server.sent.load(Ordering::SeqCst), body.len() as u64);
    }

    #[test]
    fn a_server_without_ranges_still_completes_the_file() {
        let folder = tempfile::tempdir().unwrap();
        let body = body(2);
        let server = serve(body.clone(), vec![Way::Cut(MB), Way::IgnoresRange]);
        run(job(&server, folder.path(), &body)).unwrap();
        assert_eq!(fs::read(folder.path().join("a.part")).unwrap(), body);
    }

    /// The simple version trusts the file's length, finds the wrong hash at the end and starts again:
    /// here 40 MB more, against the 8 MB behind the last note.
    #[test]
    fn a_power_cut_costs_only_what_the_disk_had_not_confirmed() {
        let folder = tempfile::tempdir().unwrap();
        let body = body(40);
        let server = serve(body.clone(), vec![Way::Whole]);
        let path = folder.path().join("a.part");
        let mut left = body.clone();
        left[33 * MB as usize..].fill(0);
        fs::write(&path, left).unwrap();
        fs::write(path.with_extension("note"), (32 * MB).to_string()).unwrap();
        run(job(&server, folder.path(), &body)).unwrap();
        assert_eq!(fs::read(&path).unwrap(), body);
        assert_eq!(server.sent.load(Ordering::SeqCst), 8 * MB);
    }

    #[test]
    fn wrong_content_and_other_servers_are_refused() {
        let folder = tempfile::tempdir().unwrap();
        let good = body(1);
        let mut other = good.clone();
        other[5] ^= 1;
        let server = serve(other, vec![Way::Whole]);
        let error = run(job(&server, folder.path(), &good)).unwrap_err();
        assert!(error.contains("damaged"), "{error}");
        let longer = serve(body(2), vec![Way::Whole]);
        assert!(run(job(&longer, folder.path(), &good)).is_err());
        let away = serve(good.clone(), vec![Way::Elsewhere]);
        let error = run(job(&away, folder.path(), &good)).unwrap_err();
        assert!(error.contains("another server"), "{error}");
        let gone = serve(good.clone(), vec![Way::Busy]);
        assert!(run(job(&gone, folder.path(), &good)).is_err());
    }

    #[test]
    fn files_are_named_by_their_hash_alone() {
        let folder = tempfile::tempdir().unwrap();
        let downloads = Downloads::new(folder.path().into());
        for bad in ["", "..", "a/b", &"A".repeat(64), &"a".repeat(63)] {
            assert!(downloads.paths("packs", bad).is_err(), "{bad}");
        }
        let key = "a".repeat(64);
        let (whole, part) = downloads.paths("packs", &key).unwrap();
        fs::create_dir_all(part.parent().unwrap()).unwrap();
        fs::write(&part, "x").unwrap();
        // Unchecked content is not handed out.
        assert_eq!(downloads.readable("packs", &key).unwrap(), None);
        fs::write(&whole, "x").unwrap();
        assert_eq!(downloads.readable("packs", &key).unwrap(), Some(whole));
        downloads.tidy();
        assert!(part.exists());
    }

    #[test]
    fn free_space_is_known() {
        let folder = tempfile::tempdir().unwrap();
        assert!(free_space(&folder.path().join("a")).unwrap() > 0);
    }
}
