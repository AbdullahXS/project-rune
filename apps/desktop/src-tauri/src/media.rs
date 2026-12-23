//! Commands for files that move in pieces: stored footage and sound, and large saved files.

use std::path::Path;

use tauri::{
    ipc::{InvokeBody, Request, Response},
    AppHandle, State,
};
use tauri_plugin_dialog::DialogExt;

use crate::{
    commands::{clean_file_name, decode_hex, header},
    store::Store,
    uploads::{read_range, Uploads},
};

type Result<T> = std::result::Result<T, String>;

fn text(error: std::io::Error) -> String {
    if error.kind() == std::io::ErrorKind::StorageFull {
        "There is not enough free space on this device to store this file.".into()
    } else {
        error.to_string()
    }
}

#[tauri::command(async)]
pub fn media_begin(store: State<'_, Store>, uploads: State<'_, Uploads>) -> Result<u64> {
    let dir = store.dir("media").map_err(text)?;
    uploads.begin(&dir, None).map_err(text)
}

#[tauri::command(async)]
pub fn media_commit(
    store: State<'_, Store>,
    uploads: State<'_, Uploads>,
    id: u64,
    key: String,
) -> Result<()> {
    match store.path("media", &key) {
        Ok(path) => uploads.commit(id, Some(path)).map_err(text),
        Err(error) => {
            uploads.abort(id);
            Err(text(error))
        }
    }
}

#[tauri::command(async)]
pub fn media_size(store: State<'_, Store>, key: String) -> Result<Option<u64>> {
    let path = store.path("media", &key).map_err(text)?;
    match std::fs::metadata(path) {
        Ok(meta) => Ok(Some(meta.len())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(text(e)),
    }
}

#[tauri::command(async)]
pub fn media_read(
    store: State<'_, Store>,
    key: String,
    offset: u64,
    length: usize,
) -> Result<Response> {
    let path = store.path("media", &key).map_err(text)?;
    read_range(&path, offset, length)
        .map(Response::new)
        .map_err(text)
}

/// Asks where to save; nothing when the user cancels.
#[tauri::command(async)]
pub fn save_begin(
    app: AppHandle,
    uploads: State<'_, Uploads>,
    request: Request<'_>,
) -> Result<Option<u64>> {
    // Header values are ASCII, so the name arrives as hex-encoded UTF-8.
    let name = decode_hex(header(&request, "x-name")?).ok_or("bad file name")?;
    let name = clean_file_name(&name);
    let mut dialog = app.dialog().file().set_file_name(&name);
    if let Some(ext) = Path::new(&name).extension().and_then(|e| e.to_str()) {
        dialog = dialog.add_filter(ext.to_uppercase(), &[ext]);
    }
    let Some(picked) = dialog.blocking_save_file() else {
        return Ok(None);
    };
    let path = picked.into_path().map_err(|e| e.to_string())?;
    let dir = path.parent().ok_or("no parent folder")?.to_path_buf();
    uploads.begin(&dir, Some(path)).map(Some).map_err(text)
}

#[tauri::command(async)]
pub fn save_commit(uploads: State<'_, Uploads>, id: u64) -> Result<()> {
    uploads.commit(id, None).map_err(text)
}

#[tauri::command(async)]
pub fn upload_append(uploads: State<'_, Uploads>, request: Request<'_>) -> Result<()> {
    let id = header(&request, "x-id")?.parse().map_err(|_| "bad id")?;
    match request.body() {
        InvokeBody::Raw(bytes) => uploads.append(id, bytes).map_err(text),
        InvokeBody::Json(_) => Err("expected a binary body".into()),
    }
}

#[tauri::command(async)]
pub fn upload_abort(uploads: State<'_, Uploads>, id: u64) {
    uploads.abort(id);
}
