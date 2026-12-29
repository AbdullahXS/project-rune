//! Windows: the service in Python, updates from within Rune, and files passed on the command line.

use std::path::PathBuf;

use tauri::{App, AppHandle, Builder, Emitter, Manager, RunEvent, Wry};

use crate::{opened::Opened, service, update};

pub fn plugins(builder: Builder<Wry>) -> Builder<Wry> {
    builder
        // Must be the first plugin: a second launch hands its files to the running window.
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            let queued = app
                .state::<Opened>()
                .queue(args.into_iter().skip(1), &PathBuf::from(cwd));
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
            if queued {
                let _ = app.emit("rune://files-opened", ());
            }
        }))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(service::plugin())
        .manage(Opened::default())
        .manage(update::Updates::default())
}

pub fn setup(app: &mut App) -> tauri::Result<()> {
    update::tidy(app.handle());
    let cwd = std::env::current_dir().unwrap_or_default();
    app.state::<Opened>().queue(std::env::args().skip(1), &cwd);
    Ok(())
}

pub fn on_event(_app: &AppHandle, _event: RunEvent) {}

/// Where the workspace on this computer answers.
pub fn service_port(app: &App) -> Option<u16> {
    app.state::<service::Service>().port()
}
