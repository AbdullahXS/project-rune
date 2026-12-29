//! iOS and Android. A file outside Rune has no path that lasts: it is copied in or out as a whole,
//! through a file in Rune's cache, so that it is never held in memory.

use std::{
    collections::VecDeque,
    fs::{self, File},
    io::{self, Read},
    path::{Path, PathBuf},
    sync::Mutex,
};

use tauri::{App, AppHandle, Builder, Emitter, Manager, RunEvent, Url, WebviewWindowBuilder, Wry};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_fs::{FsExt, OpenOptions};

use super::{text, MAX_OPEN_BYTES};
use crate::{
    films::Films,
    media::disk,
    uploads::{read_range, Uploads},
};

type Result<T> = std::result::Result<T, String>;

/// Files the system handed over, by address.
#[derive(Default)]
struct Waiting(Mutex<VecDeque<Url>>);

pub fn plugins(builder: Builder<Wry>) -> Builder<Wry> {
    #[cfg(target_os = "android")]
    let builder = builder.plugin(tauri_plugin_rune_android::init());
    builder
        .plugin(tauri_plugin_fs::init())
        .manage(Waiting::default())
}

pub fn setup(app: &mut App) -> tauri::Result<()> {
    // What an earlier run was still copying when it ended.
    let cache = app.path().app_cache_dir()?;
    let _ = fs::remove_dir_all(cache.join("saving"));
    let _ = fs::remove_dir_all(cache.join("opened"));
    Ok(())
}

pub fn open_editor(app: &App) -> tauri::Result<()> {
    let windows = &app.config().app.windows;
    let config = windows.first().ok_or(tauri::Error::WindowNotFound)?;
    let films = app.handle().clone();
    WebviewWindowBuilder::from_config(app.handle(), config)?
        .on_web_resource_request(move |_, page| films.state::<Films>().allow(page))
        .build()?;
    Ok(())
}

/// A font that Rune brings along. On Android these are inside the app's package.
pub fn font(app: &AppHandle, name: &str) -> Option<Vec<u8>> {
    let place = app.path().resource_dir().ok()?.join("fonts").join(name);
    app.fs().read(place).ok()
}

fn cache(app: &AppHandle, name: &str) -> Result<PathBuf> {
    Ok(app.path().app_cache_dir().map_err(text)?.join(name))
}

/// Asks nothing yet: iOS only takes a finished file, and one that fails leaves nothing behind.
pub fn begin_save(app: &AppHandle, uploads: &Uploads, name: &str) -> Result<Option<u64>> {
    let dir = cache(app, "saving")?;
    uploads
        .begin(&dir, Some(dir.join(name)))
        .map(Some)
        .map_err(disk)
}

/// Asks where the finished file goes, and puts it there. False when the person cancels.
pub fn finish_save(app: &AppHandle, uploads: &Uploads, id: u64) -> Result<bool> {
    let file = uploads.commit(id, None).map_err(disk)?;
    let done = hand_over(app, &file);
    let _ = fs::remove_file(&file);
    done
}

/// The dialog moves out the file of this name in Documents, which the person never sees otherwise.
#[cfg(target_os = "ios")]
fn hand_over(app: &AppHandle, file: &Path) -> Result<bool> {
    let folder = app.path().document_dir().map_err(text)?;
    let name = file.file_name().ok_or("no name")?;
    fs::create_dir_all(&folder).map_err(disk)?;
    let shown = folder.join(name);
    fs::rename(file, &shown).map_err(disk)?;
    let dialog = app.dialog().file().set_file_name(name.to_string_lossy());
    let saved = dialog.blocking_save_file().is_some();
    let _ = fs::remove_file(shown);
    Ok(saved)
}

#[cfg(target_os = "android")]
fn hand_over(app: &AppHandle, file: &Path) -> Result<bool> {
    let name = file.file_name().ok_or("no name")?.to_string_lossy();
    let mut dialog = app.dialog().file().set_file_name(name);
    if let Some(ext) = file.extension().and_then(|e| e.to_str()) {
        dialog = dialog.add_filter(ext.to_uppercase(), &[ext]);
    }
    let Some(place) = dialog.blocking_save_file() else {
        return Ok(false);
    };
    let mut options = OpenOptions::new();
    options.write(true).truncate(true);
    let mut to = app.fs().open(place, options).map_err(disk)?;
    io::copy(&mut File::open(file).map_err(disk)?, &mut to).map_err(disk)?;
    // Not every place can do this, for example one in the cloud.
    let _ = to.sync_all();
    Ok(true)
}

/// "Open in Rune", from another app or from the files on the device.
pub fn on_event(app: &AppHandle, event: RunEvent) {
    let RunEvent::Opened { urls } = event else {
        return;
    };
    // Another app names these. A `file:` address on Android could be one of Rune's own files.
    let scheme = if cfg!(target_os = "ios") {
        "file"
    } else {
        "content"
    };
    let files = urls.into_iter().filter(|url| url.scheme() == scheme);
    app.state::<Waiting>()
        .0
        .lock()
        .unwrap()
        .extend(files.take(20));
    let _ = app.emit("rune://files-opened", ());
}

fn received(app: &AppHandle) -> Result<PathBuf> {
    Ok(cache(app, "opened")?.join("file"))
}

/// The next file the system asked Rune to open: a single 0 for none, or 2, the length of the name
/// (u32 LE), the name in UTF-8 and the size (u64 LE). `read_opened` then gives the content in pieces.
pub fn next_opened(app: &AppHandle) -> Result<Vec<u8>> {
    let copy = received(app)?;
    let _ = fs::remove_file(&copy);
    let next = app.state::<Waiting>().0.lock().unwrap().pop_front();
    let Some(url) = next else {
        return Ok(vec![0]);
    };
    let name = name_of(app, &url).unwrap_or_default();
    fs::create_dir_all(cache(app, "opened")?).map_err(disk)?;
    let size = receive(app, url, &copy).map_err(disk)?;
    let mut out = Vec::with_capacity(13 + name.len());
    out.push(2);
    out.extend((name.len() as u32).to_le_bytes());
    out.extend(name.as_bytes());
    out.extend(size.to_le_bytes());
    Ok(out)
}

#[cfg(target_os = "ios")]
fn name_of(_app: &AppHandle, url: &Url) -> Option<String> {
    let path = url.to_file_path().ok()?;
    Some(path.file_name()?.to_string_lossy().into_owned())
}

/// The address says nothing; the app that holds the file knows its name.
#[cfg(target_os = "android")]
fn name_of(app: &AppHandle, url: &Url) -> Option<String> {
    app.path().file_name(url.as_str())
}

fn receive(app: &AppHandle, url: Url, copy: &Path) -> io::Result<u64> {
    let mut options = OpenOptions::new();
    options.read(true);
    let from = app.fs().open(url.clone(), options);
    let size = from.and_then(|from| {
        let mut to = File::create(copy)?;
        io::copy(&mut from.take(MAX_OPEN_BYTES + 1), &mut to)
    });
    #[cfg(target_os = "ios")]
    {
        let _ = app
            .fs()
            .stop_accessing_security_scoped_resource(url.clone());
        // iOS leaves its own copy in this folder and never clears it.
        if let Some(path) = url.to_file_path().ok().filter(|p| {
            p.parent()
                .is_some_and(|folder| folder.ends_with("Documents/Inbox"))
        }) {
            let _ = fs::remove_file(path);
        }
    }
    if size.as_ref().is_ok_and(|size| *size > MAX_OPEN_BYTES) {
        let _ = fs::remove_file(copy);
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "This file is too large to open",
        ));
    }
    size
}

/// A piece of the file `next_opened` named last.
pub fn read_opened(app: &AppHandle, offset: u64, length: usize) -> Result<Vec<u8>> {
    read_range(&received(app)?, offset, length).map_err(disk)
}
