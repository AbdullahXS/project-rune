//! Windows and macOS: files have paths, and a dialog asks for one before anything is written.

use std::{
    fs,
    path::{Path, PathBuf},
};

use tauri::{App, AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;

use super::text;
use crate::{
    commands::frame_file,
    media::disk,
    opened::{read_limited, Opened},
    panels,
    project_files::ProjectFiles,
    uploads::Uploads,
};

type Result<T> = std::result::Result<T, String>;

pub fn open_editor(app: &App) -> tauri::Result<()> {
    panels::editor_window(app)
}

/// A font that Rune brings along.
pub fn font(app: &AppHandle, name: &str) -> Option<Vec<u8>> {
    fs::read(app.path().resource_dir().ok()?.join("fonts").join(name)).ok()
}

/// Where a dialog for saving starts. Windows remembers that itself, so there is nothing to say, except
/// in the copy for the checks: that one never proposes the folders of the person at this computer.
pub fn first_folder() -> Option<PathBuf> {
    option_env!("RUNE_APP_ID")?;
    let given = std::env::var_os("RUNE_SAVE_IN").map(PathBuf::from);
    Some(given.unwrap_or_else(std::env::temp_dir))
}

/// Asks where to save; nothing when the person cancels.
pub fn begin_save(app: &AppHandle, uploads: &Uploads, name: &str) -> Result<Option<u64>> {
    let mut dialog = app.dialog().file().set_file_name(name);
    if let Some(folder) = first_folder() {
        dialog = dialog.set_directory(folder);
    }
    if let Some(ext) = Path::new(name).extension().and_then(|e| e.to_str()) {
        dialog = dialog.add_filter(ext.to_uppercase(), &[ext]);
    }
    let Some(picked) = dialog.blocking_save_file() else {
        return Ok(None);
    };
    let path = picked.into_path().map_err(text)?;
    // A Mac asks again before Rune may write another file beside the chosen one.
    let dir = if cfg!(target_os = "macos") {
        app.path().app_cache_dir().map_err(text)?.join("saving")
    } else {
        path.parent().ok_or("no parent folder")?.to_path_buf()
    };
    uploads.begin(&dir, Some(path)).map(Some).map_err(disk)
}

/// False when the person cancels, which here they can only do before.
pub fn finish_save(_app: &AppHandle, uploads: &Uploads, id: u64) -> Result<bool> {
    uploads.commit(id, None).map(|_| true).map_err(disk)
}

/// The next project file the system asked Rune to open: a single 0 for none, 1 and the file, or 3 and
/// the id of the project that is kept in it.
pub fn next_opened(app: &AppHandle) -> Result<Vec<u8>> {
    let Some(path) = app.state::<Opened>().pop() else {
        return Ok(vec![0]);
    };
    if let Some(project) = app.state::<ProjectFiles>().project_in(&path) {
        return Ok([&[3], project.as_bytes()].concat());
    }
    let content = read_limited(&path).map_err(text)?;
    Ok(frame_file(&path, content))
}
