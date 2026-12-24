//! Installs, updates and removes Rune. A double click installs. For scripts:
//!   /S            asks and shows nothing
//!   /D=<folder>   where to, as the last option; spaces need no quotes
//!   /P            shows how far it is, but asks nothing
//!   /UPDATE       from Rune itself: what Windows lists stays as it is for a copy it does not list
//!   /N            only the files: nothing in the Start menu or Windows' list of apps
//! The installed copy of this program, without the payload, is the one that removes Rune.
#![cfg_attr(not(test), windows_subsystem = "windows")]
#![cfg(windows)]

mod dialog;
mod payload;
mod place;
mod system;

use std::io;
use std::path::PathBuf;
use std::process::{Command, ExitCode};
use std::sync::atomic::AtomicU64;

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let has = |name: &str| args.iter().any(|a| a.eq_ignore_ascii_case(name));
    let quiet = has("/S");
    match run(&args, quiet, has("--uninstall")) {
        Ok(true) => ExitCode::SUCCESS,
        Ok(false) => ExitCode::from(2), // the person chose not to
        Err(e) => {
            if quiet {
                eprintln!("{e}");
            } else {
                dialog::problem(&e.to_string());
            }
            ExitCode::FAILURE
        }
    }
}

fn run(args: &[String], quiet: bool, remove: bool) -> io::Result<bool> {
    let me = std::env::current_exe()?;
    let carried = payload::Payload::open(&me)?;
    let Some(payload) = carried.filter(|_| !remove) else {
        let folder = me
            .parent()
            .ok_or_else(|| io::Error::other("Rune is not installed here."))?;
        let places = place::places(folder.into())?;
        let mut with_projects = false;
        if !quiet {
            match dialog::ask_remove()? {
                Some(projects) => with_projects = projects,
                None => return Ok(false),
            }
        }
        place::uninstall(&places, with_projects)?;
        return Ok(true);
    };
    let flag = |name: &str| args.iter().any(|a| a.eq_ignore_ascii_case(name));
    let mut folder = match folder_option(args) {
        Some(folder) => folder,
        None => place::usual_folder()?,
    };
    let listed = system::installed_at().is_some_and(|f| f == folder);
    let register = !flag("/N") && (listed || !flag("/UPDATE"));
    let done = AtomicU64::new(0);
    if quiet {
        place::install(&payload, &place::places(folder)?, register, &done)?;
        return Ok(true);
    }
    while !flag("/P") {
        match dialog::ask_install(&payload.version, &folder)? {
            dialog::Answer::Go => break,
            dialog::Answer::Cancel => return Ok(false),
            dialog::Answer::Folder => {
                if let Some(picked) = dialog::pick_folder()? {
                    folder = place::chosen_folder(picked);
                }
            }
        }
    }
    let places = place::places(folder)?;
    let made = dialog::working(payload.size(), &done, || {
        place::install(&payload, &places, register, &done)
    });
    if let Err(e) = made {
        // Rune closed for this update. The installed version is still whole: it opens again, and
        // fetches everything the next time.
        let old = places.app.join("rune.exe");
        if flag("/UPDATE") && payload.base.is_some() && old.exists() {
            dialog::problem(&e.to_string());
            Command::new(old).current_dir(&places.app).spawn()?;
            return Ok(false);
        }
        return Err(e);
    }
    Command::new(places.app.join("rune.exe"))
        .current_dir(&places.app)
        .spawn()?;
    Ok(true)
}

fn folder_option(args: &[String]) -> Option<PathBuf> {
    let at = args
        .iter()
        .position(|a| a.get(..3).is_some_and(|s| s.eq_ignore_ascii_case("/D=")))?;
    let folder = args[at..].join(" ")[3..]
        .trim_matches('"')
        .trim_end_matches('\\')
        .to_owned();
    Some(folder.into())
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_folder_with_spaces_needs_no_quotes() {
        let args = ["/S", "/D=D:\\Rune", "test\\Rune"].map(String::from);
        assert_eq!(
            super::folder_option(&args).unwrap().to_str(),
            Some("D:\\Rune test\\Rune")
        );
        assert!(super::folder_option(&args[..1]).is_none());
    }
}
