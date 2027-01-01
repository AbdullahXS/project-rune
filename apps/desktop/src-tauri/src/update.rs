//! New versions of Rune. The package behind this accepts only what Rune's own key has signed, for the
//! version it says it is. Nothing is fetched or installed until the person asks for it.
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;

use tauri::{ipc::Channel, AppHandle, Manager, State};
use tauri_plugin_updater::{Update, UpdaterExt};

/// What the whole installer is called in latest.json.
const WHOLE: &str = "windows-x86_64";

#[derive(Default)]
pub struct Updates {
    found: Mutex<Option<Update>>,
    /// Its installer, once fetched.
    installer: Mutex<Option<Vec<u8>>>,
}

fn text(error: impl std::fmt::Display) -> String {
    error.to_string()
}

/// The installer waits here. Gone again at the next start.
fn folder(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_local_data_dir()
        .map_err(text)?
        .join("update"))
}

pub fn tidy(app: &AppHandle) {
    if let Ok(folder) = folder(app) {
        let _ = std::fs::remove_dir_all(folder);
    }
}

/// Remembers the version whose small update was tried, so that a second try fetches everything.
fn tried(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(folder(app)?.with_file_name("update-tried"))
}

/// The newer version there is, if any.
#[tauri::command]
pub async fn update_check(
    app: AppHandle,
    updates: State<'_, Updates>,
) -> Result<Option<String>, String> {
    let exe = std::env::current_exe().map_err(text)?;
    let home = exe.parent().ok_or("Rune has no folder")?;
    let look = |target: Option<String>| {
        let mut builder = app
            .updater_builder()
            .timeout(Duration::from_secs(20))
            // This copy is the one to replace, wherever it is. It must stay the last option.
            .installer_arg(format!("/D={}", home.display()));
        if let Some(target) = target {
            builder = builder.target(target);
        }
        builder.build().map_err(text)
    };
    // Only what changed since this version, if there is such an update and it was not tried before.
    let small = format!("{WHOLE}-from-{}", app.package_info().version);
    let before = std::fs::read_to_string(tried(&app)?).unwrap_or_default();
    let found = match look(Some(small))?.check().await {
        Ok(None) => None,
        Ok(Some(update)) if update.version != before => Some(update),
        _ => look(None)?.check().await.map_err(text)?,
    };
    let version = found.as_ref().map(|u| u.version.clone());
    *updates.installer.lock().map_err(text)? = None;
    *updates.found.lock().map_err(text)? = found;
    Ok(version)
}

const NONE: &str = "There is no newer version";

/// Fetches the installer of the version found last, unless it is here already.
#[tauri::command]
pub async fn update_fetch(updates: State<'_, Updates>, percent: Channel<u8>) -> Result<(), String> {
    let update = updates.found.lock().map_err(text)?.clone().ok_or(NONE)?;
    if updates.installer.lock().map_err(text)?.is_some() {
        return Ok(());
    }
    let (mut have, mut said) = (0u64, 0u8);
    let bytes = update
        .download(
            |part, total| {
                have += part as u64;
                let now = (have * 100 / total.unwrap_or(u64::MAX).max(1)).min(100) as u8;
                if now > said {
                    said = now;
                    let _ = percent.send(now);
                }
            },
            || {},
        )
        .await
        .map_err(text)?;
    *updates.installer.lock().map_err(text)? = Some(bytes);
    Ok(())
}

/// Hands over to the installer, which opens Rune again. On Windows this ends Rune at once, so
/// whatever is open has to be saved before.
#[tauri::command]
pub async fn update_install(app: AppHandle, updates: State<'_, Updates>) -> Result<(), String> {
    let update = updates.found.lock().map_err(text)?.clone().ok_or(NONE)?;
    let bytes = updates.installer.lock().map_err(text)?.take().ok_or(NONE)?;
    let folder = folder(&app)?;
    std::fs::create_dir_all(&folder).map_err(text)?;
    if update.target != WHOLE {
        std::fs::write(tried(&app)?, &update.version).map_err(text)?;
    }
    // The installer is written to the folder for passing files, which not every computer lets
    // programs start from.
    std::env::set_var("TMP", &folder);
    update.install(bytes).map_err(text)
}
