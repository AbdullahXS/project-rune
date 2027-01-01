//! Projects that are also kept in a `.rune` file of the person's choice, on a computer. The library
//! stays the place where Rune works; the file is written after it, whole, and replaced in one step. The
//! web layer names projects and learns file names, and never a path to write to.

use std::{
    collections::BTreeMap,
    fs, io,
    path::{Path, PathBuf},
    sync::Mutex,
    time::UNIX_EPOCH,
};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;

use crate::{
    commands::clean_file_name,
    device,
    media::{disk, refused, NOT_THERE},
    store::write_atomic,
    uploads::Uploads,
};

type Result<T> = std::result::Result<T, String>;

/// Tells a file that somebody else has written since from the one Rune wrote.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
struct Stamp {
    bytes: u64,
    /// Milliseconds since 1970, as text.
    changed: String,
}

fn stamp(path: &Path) -> io::Result<Stamp> {
    let meta = fs::metadata(path)?;
    let changed = meta
        .modified()?
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    Ok(Stamp {
        bytes: meta.len(),
        changed: changed.as_millis().to_string(),
    })
}

#[derive(Clone, Serialize, Deserialize)]
struct Link {
    path: PathBuf,
    /// None until Rune has written the file once.
    written: Option<Stamp>,
    /// When the project that is in the file was last changed, as the web layer said.
    version: Option<String>,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
enum Now {
    /// As Rune left it, or not written yet.
    Ready,
    /// Written by somebody else since.
    Changed,
    /// Moved, deleted, or on a disk that is not there.
    Missing,
}

impl Link {
    fn now(&self) -> Now {
        match (&self.written, stamp(&self.path)) {
            (None, _) => Now::Ready,
            (Some(ours), Ok(there)) if *ours == there => Now::Ready,
            (Some(_), Ok(_)) => Now::Changed,
            (Some(_), Err(_)) => Now::Missing,
        }
    }
}

#[derive(Serialize)]
pub struct Shown {
    name: String,
    folder: String,
    now: Now,
    version: Option<String>,
}

/// Which project is in which file, as a small JSON file beside the library.
pub struct ProjectFiles {
    list: PathBuf,
    links: Mutex<BTreeMap<String, Link>>,
}

const TAKEN: &str = "Another project is kept in this file.";
const CHANGED: &str = "The file was changed outside Rune.";
const NOT_KEPT: &str = "This project is not kept in a file.";

/// Windows and Macs find the same file whatever the case of its letters.
fn same_path(a: &Path, b: &Path) -> bool {
    a.to_string_lossy().to_lowercase() == b.to_string_lossy().to_lowercase()
}

/// The same list once more, read when the first one is damaged.
fn copy_of(list: &Path) -> PathBuf {
    list.with_extension("copy.json")
}

impl ProjectFiles {
    pub fn new(list: PathBuf) -> Self {
        let read = |path: &Path| serde_json::from_slice(&fs::read(path).ok()?).ok();
        let links = read(&list)
            .or_else(|| read(&copy_of(&list)))
            .unwrap_or_default();
        Self {
            list,
            links: Mutex::new(links),
        }
    }

    fn change(&self, work: impl FnOnce(&mut BTreeMap<String, Link>) -> Result<()>) -> Result<()> {
        let mut links = self.links.lock().unwrap();
        let mut next = links.clone();
        work(&mut next)?;
        let text = serde_json::to_vec(&next).map_err(|e| e.to_string())?;
        // One after the other: whatever happens to the disk, one of them can be read.
        write_atomic(&self.list, &text).map_err(disk)?;
        write_atomic(&copy_of(&self.list), &text).map_err(disk)?;
        *links = next;
        Ok(())
    }

    fn link(&self, project: &str, path: PathBuf) -> Result<()> {
        self.change(|links| {
            if links
                .iter()
                .any(|(id, link)| id != project && same_path(&link.path, &path))
            {
                return Err(TAKEN.into());
            }
            let link = Link {
                path,
                written: None,
                version: None,
            };
            links.insert(project.into(), link);
            Ok(())
        })
    }

    fn get(&self, project: &str) -> Result<Link> {
        let links = self.links.lock().unwrap();
        links
            .get(project)
            .cloned()
            .ok_or_else(|| NOT_KEPT.to_string())
    }

    fn written(&self, project: &str, path: &Path, version: String) -> Result<()> {
        let now = stamp(path).map_err(disk)?;
        self.change(|links| {
            // Another file may have been chosen while this one was written.
            if let Some(link) = links.get_mut(project).filter(|link| link.path == path) {
                link.written = Some(now);
                link.version = Some(version);
            }
            Ok(())
        })
    }

    /// The project that is in this file, if the file is still the one Rune wrote.
    pub fn project_in(&self, path: &Path) -> Option<String> {
        let links = self.links.lock().unwrap();
        links
            .iter()
            .find(|(_, link)| {
                same_path(&link.path, path) && link.written.is_some() && link.now() == Now::Ready
            })
            .map(|(id, _)| id.clone())
    }
}

fn file_name(path: &Path) -> String {
    path.file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned()
}

/// Asks for a file and keeps the project there from now on. Its name, or nothing when the person cancels.
#[tauri::command(async)]
pub fn project_file_choose(
    app: AppHandle,
    files: State<'_, ProjectFiles>,
    project: String,
    name: String,
) -> Result<Option<String>> {
    let mut dialog = app
        .dialog()
        .file()
        .set_file_name(clean_file_name(&name))
        .add_filter("Rune project", &["rune"]);
    if let Some(folder) = device::first_folder() {
        dialog = dialog.set_directory(folder);
    }
    let Some(picked) = dialog.blocking_save_file() else {
        return Ok(None);
    };
    let mut path = picked.into_path().map_err(|e| e.to_string())?;
    if !path
        .extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("rune"))
    {
        path.as_mut_os_string().push(".rune");
        // The dialog asked about the name without the ending, so nobody agreed to replace this one.
        if path.exists() {
            return Err("There is a file of this name already.".into());
        }
    }
    let shown = file_name(&path);
    files.link(&project, path)?;
    Ok(Some(shown))
}

/// Begins to write the file. `over`: the person wants it replaced although somebody else changed it.
#[tauri::command(async)]
pub fn project_file_begin(
    app: AppHandle,
    files: State<'_, ProjectFiles>,
    uploads: State<'_, Uploads>,
    project: String,
    over: bool,
) -> Result<u64> {
    let link = files.get(&project)?;
    let folder = link.path.parent().ok_or("no parent folder")?;
    if !folder.is_dir() {
        return Err(NOT_THERE.into());
    }
    if link.now() == Now::Changed && !over {
        return Err(CHANGED.into());
    }
    // A Mac lets Rune write the chosen file and not another one beside it.
    let dir = if cfg!(target_os = "macos") {
        app.path()
            .app_cache_dir()
            .map_err(|e| e.to_string())?
            .join("saving")
    } else {
        folder.to_path_buf()
    };
    uploads.begin(&dir, Some(link.path)).map_err(refused)
}

/// Puts the finished file in its place. `version`: when the project in it was last changed. Looks once
/// more whether somebody else wrote the file in the meantime.
#[tauri::command(async)]
pub fn project_file_commit(
    files: State<'_, ProjectFiles>,
    uploads: State<'_, Uploads>,
    project: String,
    id: u64,
    version: String,
    over: bool,
) -> Result<()> {
    if !over
        && files
            .get(&project)
            .is_ok_and(|link| link.now() == Now::Changed)
    {
        uploads.abort(id);
        return Err(CHANGED.into());
    }
    let path = uploads.commit(id, None).map_err(refused)?;
    files.written(&project, &path, version)
}

#[tauri::command(async)]
pub fn project_file_list(files: State<'_, ProjectFiles>) -> BTreeMap<String, Shown> {
    let links = files.links.lock().unwrap().clone();
    links
        .into_iter()
        .map(|(id, link)| {
            let folder = link.path.parent().unwrap_or(Path::new(""));
            let shown = Shown {
                name: file_name(&link.path),
                folder: folder.to_string_lossy().into_owned(),
                now: link.now(),
                version: link.version,
            };
            (id, shown)
        })
        .collect()
}

/// The project goes on in Rune alone. The file stays where it is.
#[tauri::command(async)]
pub fn project_file_forget(files: State<'_, ProjectFiles>, project: String) -> Result<()> {
    files.change(|links| {
        links.remove(&project);
        Ok(())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_is_known_again_until_somebody_else_writes_it() {
        let dir = tempfile::tempdir().unwrap();
        let list = dir.path().join("project-files.json");
        let path = dir.path().join("Shop.rune");
        let files = ProjectFiles::new(list.clone());
        files.link("d_1", path.clone()).unwrap();
        // Chosen, not written: whatever is there is not this project yet.
        fs::write(&path, b"older").unwrap();
        assert_eq!(files.project_in(&path), None);
        assert_eq!(files.get("d_1").unwrap().now(), Now::Ready);

        fs::write(&path, b"ours").unwrap();
        files.written("d_1", &path, "2026-12-29".into()).unwrap();
        let again = ProjectFiles::new(list);
        assert_eq!(again.project_in(&path).as_deref(), Some("d_1"));
        let version = again.get("d_1").unwrap().version;
        assert_eq!(version.as_deref(), Some("2026-12-29"));

        fs::write(&path, b"by somebody else").unwrap();
        assert_eq!(again.get("d_1").unwrap().now(), Now::Changed);
        assert_eq!(again.project_in(&path), None);
        fs::remove_file(&path).unwrap();
        assert_eq!(again.get("d_1").unwrap().now(), Now::Missing);
    }

    /// What stops a write leaves the old file whole, nothing beside it, and a sentence.
    #[cfg(windows)]
    #[test]
    fn a_file_that_cannot_be_written_stays_as_it_was() {
        use std::os::windows::fs::OpenOptionsExt;

        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("Shop.rune");
        fs::write(&path, b"the old one").unwrap();
        let uploads = Uploads::default();
        let write = || {
            let id = uploads.begin(dir.path(), Some(path.clone())).unwrap();
            uploads.append(id, b"the new one").unwrap();
            uploads.commit(id, None).map_err(refused)
        };
        let alone = || fs::read_dir(dir.path()).unwrap().count() == 1;

        let held = fs::OpenOptions::new()
            .read(true)
            .share_mode(1) // others may read, not write or replace
            .open(&path)
            .unwrap();
        let said = write().unwrap_err();
        assert!(said.contains("open") || said.contains("in use"), "{said}");
        drop(held);
        assert!(alone());
        assert_eq!(fs::read(&path).unwrap(), b"the old one");

        let usual = fs::metadata(&path).unwrap().permissions();
        let mut rights = usual.clone();
        rights.set_readonly(true);
        fs::set_permissions(&path, rights).unwrap();
        let said = write().unwrap_err();
        assert!(said.contains("read-only"), "{said}");
        assert!(alone());
        assert_eq!(fs::read(&path).unwrap(), b"the old one");

        fs::set_permissions(&path, usual).unwrap();
        write().unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"the new one");
    }

    #[test]
    fn what_a_person_reads_names_no_error_number() {
        for kind in [
            io::ErrorKind::NotFound,
            io::ErrorKind::PermissionDenied,
            io::ErrorKind::StorageFull,
        ] {
            let said = refused(kind.into());
            assert!(said.ends_with('.') && !said.contains("os error"), "{said}");
        }
        if cfg!(windows) {
            let gone = refused(io::Error::from_raw_os_error(1167));
            assert_eq!(gone, NOT_THERE);
        }
    }

    #[test]
    fn two_projects_cannot_share_a_file() {
        let dir = tempfile::tempdir().unwrap();
        let files = ProjectFiles::new(dir.path().join("list.json"));
        let path = dir.path().join("a.rune");
        files.link("d_1", path.clone()).unwrap();
        let same = files.link("d_2", dir.path().join("A.rune"));
        assert_eq!(same.unwrap_err(), TAKEN);
        files.link("d_1", path).unwrap();
        files.link("d_2", dir.path().join("b.rune")).unwrap();
    }

    #[test]
    fn a_finished_file_does_not_count_for_one_chosen_since() {
        let dir = tempfile::tempdir().unwrap();
        let files = ProjectFiles::new(dir.path().join("list.json"));
        let (first, second) = (dir.path().join("1.rune"), dir.path().join("2.rune"));
        fs::write(&first, b"x").unwrap();
        files.link("d_1", second).unwrap();
        files.written("d_1", &first, "now".into()).unwrap();
        assert!(files.get("d_1").unwrap().written.is_none());
    }

    #[test]
    fn a_damaged_list_is_read_from_its_copy() {
        let dir = tempfile::tempdir().unwrap();
        let list = dir.path().join("list.json");
        let file = dir.path().join("One.rune");
        ProjectFiles::new(list.clone())
            .link("d_one", file.clone())
            .unwrap();
        fs::write(&list, b"{ half").unwrap();
        let again = ProjectFiles::new(list.clone());
        assert_eq!(again.get("d_one").unwrap().path, file);
        // And the next change writes a whole list again.
        again.link("d_two", dir.path().join("Two.rune")).unwrap();
        fs::remove_file(copy_of(&list)).unwrap();
        let last = ProjectFiles::new(list);
        assert!(last.get("d_one").is_ok() && last.get("d_two").is_ok());
    }

    #[test]
    fn a_damaged_list_without_a_copy_is_an_empty_one() {
        let dir = tempfile::tempdir().unwrap();
        let list = dir.path().join("list.json");
        fs::write(&list, b"{ half").unwrap();
        assert!(ProjectFiles::new(list).links.lock().unwrap().is_empty());
    }
}
