mod ai;
mod commands;
mod device;
mod downloads;
mod extension_frame;
mod films;
mod fonts;
mod media;
mod net;
#[cfg(desktop)]
mod opened;
#[cfg(desktop)]
mod panels;
#[cfg(desktop)]
mod project_files;
mod secrets;
#[cfg(windows)]
mod service;
mod store;
#[cfg(windows)]
mod update;
mod uploads;

use store::Store;
use tauri::Manager;
use uploads::Uploads;

/// Names Rune's data and its entry in the system's key store; the same as in tauri.conf.json. Checks
/// build a copy with another one, so that they never meet the projects of the person at this computer.
#[cfg(not(target_os = "android"))]
const ID: &str = match option_env!("RUNE_APP_ID") {
    Some(id) => id,
    None => "dev.rune.desktop",
};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    device::plugins(tauri::Builder::default())
        .plugin(device::plugin())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .register_uri_scheme_protocol(extension_frame::SCHEME, |_context, request| {
            extension_frame::respond(request.uri().path())
        })
        .register_uri_scheme_protocol(fonts::SCHEME, |context, request| {
            fonts::respond(request.uri(), |name| {
                device::font(context.app_handle(), name)
            })
        })
        .manage(Uploads::default())
        .manage(ai::Questions::default())
        .setup(|app| {
            device::setup(app)?;
            let store = Store::new(app.path().app_local_data_dir()?.join("library"));
            uploads::remove_abandoned(&store.dir("media")?);
            app.manage(store);
            let downloads =
                downloads::Downloads::new(app.path().app_local_data_dir()?.join("downloads"));
            downloads.tidy();
            app.manage(downloads);
            #[cfg(desktop)]
            app.manage(project_files::ProjectFiles::new(
                app.path().app_local_data_dir()?.join("project-files.json"),
            ));
            app.manage(films::Films::new(
                app.path().app_local_data_dir()?.join("films-from"),
                device::service_port(app),
            ));
            device::open_editor(app)?;
            Ok(())
        })
        .on_window_event(|_window, _event| {
            #[cfg(desktop)]
            panels::on_window_event(_window, _event);
        })
        .invoke_handler(tauri::generate_handler![
            commands::store_get,
            commands::store_put,
            commands::store_delete,
            commands::store_keys,
            #[cfg(desktop)]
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
            #[cfg(desktop)]
            project_files::project_file_choose,
            #[cfg(desktop)]
            project_files::project_file_begin,
            #[cfg(desktop)]
            project_files::project_file_commit,
            #[cfg(desktop)]
            project_files::project_file_list,
            #[cfg(desktop)]
            project_files::project_file_forget,
            #[cfg(mobile)]
            commands::opened_read,
            commands::secret_get,
            commands::secret_set,
            commands::secret_delete,
            #[cfg(windows)]
            service::service_start,
            #[cfg(windows)]
            service::service_kept,
            #[cfg(windows)]
            service::service_show,
            #[cfg(windows)]
            service::backup::service_backup,
            #[cfg(windows)]
            service::backup::service_restore,
            #[cfg(windows)]
            service::backup::service_copy_stop,
            downloads::download_fetch,
            downloads::download_stop,
            downloads::download_list,
            downloads::download_read,
            downloads::download_keep,
            downloads::download_remove,
            #[cfg(windows)]
            update::update_check,
            #[cfg(windows)]
            update::update_fetch,
            #[cfg(windows)]
            update::update_install,
            films::films_from,
            ai::ai_connect,
            ai::ai_connection,
            ai::ai_forget,
            ai::ai_send,
            ai::ai_stop,
        ])
        .build(tauri::generate_context!())
        .expect("error while running Rune")
        .run(|app, event| {
            if matches!(event, tauri::RunEvent::Exit) {
                app.state::<Uploads>().abort_all();
            }
            device::on_event(app, event);
        });
}
