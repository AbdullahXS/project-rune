mod commands;
mod extension_frame;
mod fonts;
mod opened;
mod service;
mod store;

use std::path::PathBuf;

use opened::Opened;
use store::Store;
use tauri::{Emitter, Manager};

pub fn run() {
    tauri::Builder::default()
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
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(service::plugin())
        .register_uri_scheme_protocol(extension_frame::SCHEME, |_context, request| {
            extension_frame::respond(request.uri().path())
        })
        .register_uri_scheme_protocol(fonts::SCHEME, |context, request| {
            let folder = context
                .app_handle()
                .path()
                .resource_dir()
                .unwrap_or_default();
            fonts::respond(request.uri(), &folder.join("fonts"))
        })
        .manage(Opened::default())
        .setup(|app| {
            app.manage(Store::new(app.path().app_local_data_dir()?.join("library")));
            let cwd = std::env::current_dir().unwrap_or_default();
            app.state::<Opened>().queue(std::env::args().skip(1), &cwd);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::store_get,
            commands::store_put,
            commands::store_delete,
            commands::store_keys,
            commands::file_open,
            commands::file_save,
            commands::take_opened_files,
            commands::secret_get,
            commands::secret_set,
            commands::secret_delete,
            service::service_start,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Rune");
}
