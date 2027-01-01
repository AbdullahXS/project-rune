//! The workspace on this computer in one file, and back (see backend/app/local_backup.py). A restore
//! builds a new workspace beside the one in use, which goes on working until the new one is complete.
//! The page never learns or chooses a path.

use std::{
    fs::{self, File},
    io::{self, BufRead, BufReader},
    path::Path,
    time::{Duration, Instant},
};

use serde_json::Value;
use tauri::{ipc::Channel, AppHandle, State};
use tauri_plugin_dialog::{DialogExt, FileDialogBuilder};

use super::Service;
use crate::{commands::clean_file_name, device};

const ENDING: &str = "runeworkspace";

/// A database that was just stopped, or a virus scanner, can hold a file a moment longer.
fn rename(from: &Path, to: &Path) -> io::Result<()> {
    let began = Instant::now();
    loop {
        match fs::rename(from, to) {
            Err(e)
                if e.kind() == io::ErrorKind::PermissionDenied
                    && began.elapsed() < Duration::from_secs(15) =>
            {
                std::thread::sleep(Duration::from_millis(100));
            }
            done => return done,
        }
    }
}

/// A complete workspace waits beside the one in use: it takes its place. That one is only renamed.
pub fn place_restored(data: &Path) -> io::Result<()> {
    let restored = data.with_file_name("service.restored");
    if !restored.is_dir() {
        return Ok(());
    }
    if data.exists() {
        let mut before = data.with_file_name("service-before-restore");
        for n in 2.. {
            if !before.exists() {
                break;
            }
            before = data.with_file_name(format!("service-before-restore-{n}"));
        }
        rename(data, &before)?;
    }
    rename(&restored, data)
}

impl Service {
    fn stop(&self) -> Result<(), String> {
        let ended = self.running.lock().map_err(|e| e.to_string())?.take();
        if let Some((mut child, _)) = ended {
            // It stops, with its database, once nobody holds the other end.
            drop(child.stdin.take());
            child.wait().map_err(|e| e.to_string())?;
        }
        Ok(())
    }

    /// `make` or `restore`. What the program says at the end.
    fn copy(&self, what: &str, file: &Path, on_share: impl Fn(f64)) -> Result<Value, String> {
        let mut copying = self.copying.lock().map_err(|e| e.to_string())?;
        if copying.is_some() {
            return Err("Another backup is under way.".into());
        }
        let log = self.data.with_file_name("service-backup.log");
        let failed = |e: io::Error| format!("The backup could not start: {e}");
        let mut child = self
            .python("app.local_backup", File::create(&log).map_err(failed)?)
            .arg(what)
            .arg(&self.data)
            .arg(file)
            .spawn()
            .map_err(failed)?;
        *copying = child.stdin.take();
        drop(copying);

        let mut answer = Err(format!(
            "That did not work. Details are in {}",
            log.display()
        ));
        for line in child
            .stdout
            .take()
            .into_iter()
            .flat_map(|out| BufReader::new(out).lines())
        {
            let Ok(said) = line
                .map_err(|_| ())
                .and_then(|l| serde_json::from_str(&l).map_err(|_| ()))
            else {
                continue;
            };
            let said: Value = said;
            if let Some(share) = said["share"].as_f64() {
                on_share(share);
            } else if let Some(problem) = said["error"].as_str() {
                answer = Err(problem.to_string());
            } else if said["done"].is_object() {
                answer = Ok(said["done"].clone());
            }
        }
        let _ = child.wait();
        if let Ok(mut copying) = self.copying.lock() {
            *copying = None;
        }
        answer
    }
}

fn dialog(app: &AppHandle) -> FileDialogBuilder<tauri::Wry> {
    let dialog = app.dialog().file().add_filter("Rune workspace", &[ENDING]);
    match device::first_folder() {
        Some(folder) => dialog.set_directory(folder),
        None => dialog,
    }
}

/// Asks for a place and writes the file there. How many stored files were missing, or nothing when
/// the person cancels the dialog.
#[tauri::command(async)]
pub fn service_backup(
    app: AppHandle,
    service: State<'_, Service>,
    name: String,
    share: Channel<f64>,
) -> Result<Option<u64>, String> {
    let Some(picked) = dialog(&app)
        .set_file_name(clean_file_name(&name))
        .blocking_save_file()
    else {
        return Ok(None);
    };
    let mut path = picked.into_path().map_err(|e| e.to_string())?;
    if !path
        .extension()
        .is_some_and(|e| e.eq_ignore_ascii_case(ENDING))
    {
        path.as_mut_os_string().push(format!(".{ENDING}"));
        // The dialog asked about the name without the ending, so nobody agreed to replace this one.
        if path.exists() {
            return Err("There is a file of this name already.".into());
        }
    }
    // Its database has to run.
    service.start()?;
    let done = service.copy("make", &path, |n| drop(share.send(n)))?;
    Ok(Some(done["missing"].as_u64().unwrap_or(0)))
}

/// Asks for such a file and opens it in place of the workspace that is here. False when the person
/// cancels the dialog. Afterwards the page has to start anew.
#[tauri::command(async)]
pub fn service_restore(
    app: AppHandle,
    service: State<'_, Service>,
    share: Channel<f64>,
) -> Result<bool, String> {
    let Some(picked) = dialog(&app).blocking_pick_file() else {
        return Ok(false);
    };
    let path = picked.into_path().map_err(|e| e.to_string())?;
    service.copy("restore", &path, |n| drop(share.send(n)))?;
    service.stop()?;
    place_restored(&service.data)
        .map_err(|e| format!("Close Rune and open it again to finish restoring. ({e})"))?;
    Ok(true)
}

/// Whoever asked for the backup or the restore gets the answer that it was stopped.
#[tauri::command(async)]
pub fn service_copy_stop(service: State<'_, Service>) -> Result<(), String> {
    service.copying.lock().map_err(|e| e.to_string())?.take();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn workspace(folder: &Path, says: &str) {
        fs::create_dir_all(folder).unwrap();
        fs::write(folder.join("owner.json"), says).unwrap();
    }

    #[test]
    fn a_restored_workspace_takes_the_place_and_the_one_before_is_kept() {
        let all = tempfile::tempdir().unwrap();
        let data = all.path().join("service");
        let says =
            |name: &str| fs::read_to_string(all.path().join(name).join("owner.json")).unwrap();
        // Nothing waits: nothing happens.
        place_restored(&data).unwrap();
        assert!(!data.exists());
        // A computer without a workspace.
        workspace(&all.path().join("service.restored"), "first");
        place_restored(&data).unwrap();
        assert_eq!(says("service"), "first");
        for (n, before) in ["service-before-restore", "service-before-restore-2"]
            .iter()
            .enumerate()
        {
            let here = says("service");
            workspace(&all.path().join("service.restored"), &format!("next {n}"));
            place_restored(&data).unwrap();
            assert_eq!(says("service"), format!("next {n}"));
            assert_eq!(says(before), here);
        }
        assert!(!all.path().join("service.restored").exists());
        assert_eq!(says("service-before-restore"), "first");
    }
}
