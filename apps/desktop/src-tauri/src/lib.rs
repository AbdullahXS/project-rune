mod ai;
mod commands;
mod downloads;
mod extension_frame;
mod fonts;
mod media;
mod opened;
mod panels;
mod service;
mod store;
mod update;
mod uploads;

use std::path::PathBuf;

use opened::Opened;
use store::Store;
use tauri::{Emitter, Manager};
use uploads::Uploads;

/// Names Rune's data and its entry in Credential Manager; the same as in tauri.conf.json. Checks build
/// a copy with another one, so that they never meet the projects of the person at this computer.
const ID: &str = match option_env!("RUNE_APP_ID") {
    Some(id) => id,
    None => "dev.rune.desktop",
};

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
        .plugin(tauri_plugin_updater::Builder::new().build())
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
        .manage(Uploads::default())
        .manage(update::Updates::default())
        .manage(ai::Questions::default())
        .setup(|app| {
            update::tidy(app.handle());
            let store = Store::new(app.path().app_local_data_dir()?.join("library"));
            uploads::remove_abandoned(&store.dir("media")?);
            app.manage(store);
            let downloads =
                downloads::Downloads::new(app.path().app_local_data_dir()?.join("downloads"));
            downloads.tidy();
            app.manage(downloads);
            let cwd = std::env::current_dir().unwrap_or_default();
            app.state::<Opened>().queue(std::env::args().skip(1), &cwd);
            panels::editor_window(app)?;
            Ok(())
        })
        .on_window_event(panels::on_window_event)
        .invoke_handler(tauri::generate_handler![
            commands::store_get,
            commands::store_put,
            commands::store_delete,
            commands::store_keys,
            commands::file_open,
            media::media_begin,
            media::media_commit,
            media::media_size,
            media::media_read,
            media::save_begin,
            media::save_commit,
            media::upload_append,
            media::upload_abort,
            commands::take_opened_files,
            commands::secret_get,
            commands::secret_set,
            commands::secret_delete,
            service::service_start,
            downloads::download_fetch,
            downloads::download_stop,
            downloads::download_list,
            downloads::download_read,
            downloads::download_keep,
            downloads::download_remove,
            update::update_check,
            update::update_install,
            ai::ai_connect,
            ai::ai_connection,
            ai::ai_forget,
            ai::ai_send,
            ai::ai_stop,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Rune");
}
