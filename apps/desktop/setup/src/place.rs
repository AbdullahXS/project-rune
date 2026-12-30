//! Puts Rune in its folder and takes it out again. The new version is complete before the old one
//! goes, and only files Rune brought are ever deleted.
use std::collections::BTreeSet;
use std::fs;
use std::io;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::AtomicU64;
use std::time::Duration;

use crate::payload::Payload;
use crate::system;

/// The files Rune brought, one path a line. Its presence marks a folder as ours.
const LIST: &str = "installed.txt";
const UNINSTALLER: &str = "uninstall.exe";
const NO_WINDOW: u32 = 0x0800_0000;

pub struct Places {
    pub app: PathBuf,
    new: PathBuf,
    old: PathBuf,
    pub data: PathBuf,
}

fn local() -> io::Result<PathBuf> {
    std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .ok_or_else(|| io::Error::other("Windows does not say where apps go (LOCALAPPDATA)."))
}

/// Where Rune is now, or where it goes unless the person says otherwise.
pub fn usual_folder() -> io::Result<PathBuf> {
    match system::installed_at() {
        Some(folder) if folder.is_absolute() => Ok(folder),
        _ => Ok(local()?.join("Rune")),
    }
}

/// A folder with other things in it gets one for Rune inside.
pub fn chosen_folder(picked: PathBuf) -> PathBuf {
    let ours = picked.join(LIST).exists() || system::installed_at().is_some_and(|f| f == picked);
    if ours || (picked.parent().is_some() && is_empty(&picked)) {
        picked
    } else {
        picked.join("Rune")
    }
}

pub fn places(app: PathBuf) -> io::Result<Places> {
    let name = app.file_name().filter(|_| app.is_absolute());
    let name = name.ok_or_else(|| io::Error::other("Rune needs a folder of its own."))?;
    let beside = |end: &str| {
        let mut name = name.to_os_string();
        name.push(end);
        app.with_file_name(name)
    };
    Ok(Places {
        new: beside(".new"),
        old: beside(".old"),
        data: local()?.join("dev.rune.desktop"),
        app,
    })
}

/// Virus scanners hold new files for a moment.
fn patiently(mut act: impl FnMut() -> io::Result<()>) -> io::Result<()> {
    for _ in 0..40 {
        match act() {
            Err(e) if matches!(e.raw_os_error(), Some(5 | 32 | 145)) => {
                std::thread::sleep(Duration::from_millis(100));
            }
            done => return done,
        }
    }
    act()
}

/// Deletes what the folder's list names, then the folders that are empty. Other files stay.
fn clear(folder: &Path, keep: Option<&str>) -> io::Result<()> {
    let list = match fs::read_to_string(folder.join(LIST)) {
        Ok(list) => list,
        Err(e) if e.kind() == io::ErrorKind::NotFound => {
            // Not ours; an empty one is in nobody's way.
            _ = fs::remove_dir(folder);
            return Ok(());
        }
        Err(e) => return Err(e),
    };
    let mut folders = BTreeSet::new();
    for line in list.lines() {
        let path = Path::new(line);
        let plain = path
            .components()
            .all(|c| matches!(c, std::path::Component::Normal(_)));
        if !plain || line.is_empty() || Some(line) == keep {
            continue;
        }
        folders.extend(
            path.ancestors()
                .skip(1)
                .filter(|p| !p.as_os_str().is_empty())
                .map(PathBuf::from),
        );
        match patiently(|| fs::remove_file(folder.join(path))) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(e),
            _ => {}
        }
    }
    // The longest first, so that each is empty when its turn comes.
    for f in folders.iter().rev() {
        _ = fs::remove_dir(folder.join(f));
    }
    if keep.is_none() {
        _ = fs::remove_file(folder.join(LIST));
        _ = fs::remove_dir(folder);
    }
    Ok(())
}

fn is_empty(folder: &Path) -> bool {
    fs::read_dir(folder).is_ok_and(|mut d| d.next().is_none())
}

/// `register` is off only for checks, which must leave the installed Rune alone.
pub fn install(
    payload: &Payload,
    places: &Places,
    register: bool,
    done: &AtomicU64,
) -> io::Result<()> {
    for left in [&places.new, &places.old] {
        if left.exists() {
            clear(left, None)?;
        }
    }
    for left in [&places.new, &places.old] {
        if left.exists() {
            let text = format!("{} is in the way. Move it and try again.", left.display());
            return Err(io::Error::other(text));
        }
    }
    fs::create_dir_all(&places.new)?;
    let mut list: Vec<String> = payload.files().map(|p| p.display().to_string()).collect();
    list.push(UNINSTALLER.into());
    // First, so that an interrupted installation can be cleared away.
    fs::write(places.new.join(LIST), list.join("\n"))?;
    let made = payload
        .unpack(&places.new, &places.app, done)
        .and_then(|()| {
            fs::write(places.new.join(UNINSTALLER), payload.program()?)?;
            system::close_running(&places.app)?;
            retire(places)?;
            patiently(|| fs::rename(&places.new, &places.app))
        });
    if let Err(e) = made {
        if places.old.exists() && !places.app.exists() {
            _ = patiently(|| fs::rename(&places.old, &places.app));
        }
        _ = clear(&places.new, None);
        return Err(e);
    }
    if places.old.exists() {
        // The new version works whether or not this can be tidied up now.
        _ = clear(&places.old, None);
        _ = bring_back(&places.old, &places.app);
    }
    if !register {
        return Ok(());
    }
    system::register(&places.app, &payload.version, payload.size())?;
    if system::has_webview() {
        Ok(())
    } else {
        webview(payload, places)
    }
}

/// Moves the installed version aside.
fn retire(places: &Places) -> io::Result<()> {
    let app = &places.app;
    if !app.exists() {
        return Ok(());
    }
    if !app.join(LIST).exists() && !is_empty(app) {
        let former = app.join(UNINSTALLER);
        if !former.exists() || system::installed_at().is_none_or(|f| f != *app) {
            let text = format!(
                "{} holds something other than Rune. Choose another folder.",
                app.display()
            );
            return Err(io::Error::other(text));
        }
        // The first alphas came with another installer. `_?=` makes it wait and stay in place;
        // it leaves the projects alone.
        let mut old = Command::new(&former);
        old.arg("/S").raw_arg(format!("_?={}", app.display()));
        old.status()?;
        _ = patiently(|| fs::remove_file(&former));
        if !app.exists() {
            return Ok(());
        }
    }
    patiently(|| fs::rename(app, &places.old))
}

/// Moves what a person kept in Rune's folder from the old version to the new one. Says whether the old
/// folder is gone: what is in both places stays where it is.
fn bring_back(from: &Path, to: &Path) -> io::Result<bool> {
    if !from.exists() {
        return Ok(true);
    }
    let mut emptied = true;
    for entry in fs::read_dir(from)? {
        let from = entry?.path();
        let to = to.join(from.file_name().unwrap_or_default());
        if !to.exists() {
            match patiently(|| fs::rename(&from, &to)) {
                // Deleted before, and gone only now that nobody holds it any more.
                Err(e) if e.kind() == io::ErrorKind::NotFound => {}
                done => done?,
            }
        } else if from.is_dir() {
            emptied &= bring_back(&from, &to)?;
        } else {
            emptied = false;
        }
    }
    // Waits only for a folder that can go.
    Ok(emptied && patiently(|| fs::remove_dir(from)).is_ok())
}

fn webview(payload: &Payload, places: &Places) -> io::Result<()> {
    let file = places.app.join("webview2-setup.exe");
    let result = payload.write_webview(&file).and_then(|there| {
        if !there {
            return Err(io::Error::other(
                "Rune needs Microsoft Edge WebView2, which is not on this computer.",
            ));
        }
        Command::new(&file).args(["/silent", "/install"]).status()
    });
    _ = patiently(|| fs::remove_file(&file));
    let code = result?;
    if code.success() || system::has_webview() {
        Ok(())
    } else {
        Err(io::Error::other(format!(
            "Microsoft Edge WebView2 could not be installed ({code})."
        )))
    }
}

pub fn uninstall(places: &Places, with_projects: bool) -> io::Result<()> {
    if !places.app.join(LIST).exists() {
        return Err(io::Error::other("Rune is not installed here."));
    }
    system::close_running(&places.app)?;
    // A folder in use cannot be deleted.
    std::env::set_current_dir(places.app.parent().unwrap_or(Path::new("C:\\")))?;
    clear(&places.app, Some(UNINSTALLER))?;
    if system::installed_at().is_some_and(|f| f == places.app) {
        system::unregister();
    }
    _ = fs::remove_file(places.app.join(LIST));
    if with_projects && places.data.exists() {
        patiently(|| fs::remove_dir_all(&places.data))?;
    }
    // A running program cannot delete itself: a moment later, Windows' own command line does.
    let (me, folder) = (places.app.join(UNINSTALLER), &places.app);
    Command::new("cmd.exe")
        .raw_arg(format!(
            "/d /c \"for /l %i in (1,1,30) do @if exist \"{0}\" (ping -n 2 127.0.0.1 >nul & del /q \"{0}\") & rmdir \"{1}\"\"",
            me.display(),
            folder.display()
        ))
        .creation_flags(NO_WINDOW)
        .spawn()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clears_only_what_the_list_names() {
        let dir = tempfile::tempdir().unwrap();
        let app = dir.path().join("Rune");
        fs::create_dir_all(app.join("a/b")).unwrap();
        for f in ["rune.exe", "a/b/one", "a/theirs", "uninstall.exe"] {
            fs::write(app.join(f), "x").unwrap();
        }
        fs::write(dir.path().join("outside"), "x").unwrap();
        fs::write(
            app.join(LIST),
            "rune.exe\na/b/one\n../outside\ngone\nuninstall.exe",
        )
        .unwrap();
        clear(&app, Some(UNINSTALLER)).unwrap();
        assert!(app.join("uninstall.exe").exists() && app.join("a/theirs").exists());
        assert!(!app.join("rune.exe").exists() && !app.join("a/b").exists());
        clear(&app, None).unwrap();
        assert!(!app.join("uninstall.exe").exists());
        assert!(app.join("a/theirs").exists() && dir.path().join("outside").exists());
    }

    #[test]
    fn keeps_what_a_person_put_there() {
        let dir = tempfile::tempdir().unwrap();
        let (old, new) = (dir.path().join("old"), dir.path().join("new"));
        for f in [
            "old/fonts/mine",
            "old/own/b",
            "old/both",
            "new/fonts/ours",
            "new/both",
        ] {
            let f = dir.path().join(f);
            fs::create_dir_all(f.parent().unwrap()).unwrap();
            fs::write(&f, f.display().to_string()).unwrap();
        }
        bring_back(&old, &new).unwrap();
        assert!(new.join("fonts/mine").exists() && new.join("own/b").exists());
        assert!(fs::read_to_string(new.join("both"))
            .unwrap()
            .contains("new"));
        // Never overwritten, never deleted.
        assert!(old.join("both").exists());
    }

    #[test]
    fn an_emptied_folder_goes_as_soon_as_nobody_holds_it() {
        use std::os::windows::fs::OpenOptionsExt;
        let dir = tempfile::tempdir().unwrap();
        let (old, new) = (dir.path().join("old"), dir.path().join("new"));
        fs::create_dir_all(old.join("fonts")).unwrap();
        fs::create_dir_all(new.join("fonts")).unwrap();
        // As a virus scanner does: open, and nobody may delete it meanwhile.
        let held = [old.join("fonts"), old.clone()].map(|folder| {
            fs::OpenOptions::new()
                .read(true)
                .share_mode(3)
                .custom_flags(0x0200_0000) // FILE_FLAG_BACKUP_SEMANTICS, needed for a folder
                .open(folder)
                .unwrap()
        });
        let scanner = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(400));
            drop(held);
        });
        bring_back(&old, &new).unwrap();
        scanner.join().unwrap();
        assert!(!old.exists());
    }
}
