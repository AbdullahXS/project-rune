//! macOS: the menu bar, and files that arrive as an event instead of on the command line.

use std::sync::OnceLock;

use objc2::{
    ffi, msg_send,
    runtime::{AnyClass, AnyObject, Imp, Sel},
    sel, MainThreadMarker,
};
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem, Submenu},
    App, AppHandle, Builder, Emitter, Manager, RunEvent, Wry,
};

use crate::{opened::Opened, uploads};

const QUIT: &str = "quit";

pub fn plugins(builder: Builder<Wry>) -> Builder<Wry> {
    builder
        .manage(Opened::default())
        .menu(menu)
        .on_menu_event(|app, event| {
            // The system's own Quit would end Rune without a word to the page, which may still have
            // to save. Closing the window asks it first, and Rune ends with its window.
            if event.id() == QUIT {
                close_editor(app);
            }
        })
}

/// Asks the page to save and to let go of the window; Rune ends with it. False when there is none.
fn close_editor(app: &AppHandle) -> bool {
    app.get_webview_window("main")
        .is_some_and(|window| window.close().is_ok())
}

static APP: OnceLock<AppHandle> = OnceLock::new();

/// Values of `NSApplicationTerminateReply`.
const NOT_NOW: usize = 0;
const NOW: usize = 1;

/// The system asks this when Quit is chosen in the Dock, and before logging out or shutting down.
/// Like a browser, Rune says "not now" and ends by itself as soon as the page has saved. Whoever is
/// logging out may have to do so once more, and has lost nothing.
extern "C-unwind" fn should_terminate(_: *mut AnyObject, _: Sel, _: *mut AnyObject) -> usize {
    if APP.get().is_some_and(close_editor) {
        NOT_NOW
    } else {
        NOW
    }
}

/// Tauri's application object leaves that question unanswered, which means yes: it is answered here.
fn answer_quit(app: &AppHandle) {
    if MainThreadMarker::new().is_none() || APP.set(app.clone()).is_err() {
        return;
    }
    let Some(class) = AnyClass::get(c"NSApplication") else {
        return;
    };
    // SAFETY: on the main thread, where the application and its delegate live. The function has the
    // arguments and the result of `applicationShouldTerminate:`, which the text after it describes:
    // an unsigned word from an object, a selector and an object. A class that has the method already
    // keeps its own.
    unsafe {
        let application: *mut AnyObject = msg_send![class, sharedApplication];
        let delegate: *mut AnyObject = msg_send![application, delegate];
        if delegate.is_null() {
            return;
        }
        let method = std::mem::transmute::<
            extern "C-unwind" fn(*mut AnyObject, Sel, *mut AnyObject) -> usize,
            Imp,
        >(should_terminate);
        let _ = ffi::class_addMethod(
            ffi::object_getClass(delegate).cast_mut(),
            sel!(applicationShouldTerminate:),
            method,
            c"Q@:@".as_ptr(),
        );
    }
}

/// What every Mac app has. The commands of the editor are in its own menu bar, in the window.
fn menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let line = || PredefinedMenuItem::separator(app);
    let quit = MenuItem::with_id(app, QUIT, "Quit Rune", true, Some("Cmd+Q"))?;
    Menu::with_items(
        app,
        &[
            &Submenu::with_items(
                app,
                "Rune",
                true,
                &[
                    &PredefinedMenuItem::about(app, None, None)?,
                    &line()?,
                    &PredefinedMenuItem::services(app, None)?,
                    &line()?,
                    &PredefinedMenuItem::hide(app, None)?,
                    &PredefinedMenuItem::hide_others(app, None)?,
                    &PredefinedMenuItem::show_all(app, None)?,
                    &line()?,
                    &quit,
                ],
            )?,
            // Without these, the keys for them do nothing in a text field.
            &Submenu::with_items(
                app,
                "Edit",
                true,
                &[
                    &PredefinedMenuItem::undo(app, None)?,
                    &PredefinedMenuItem::redo(app, None)?,
                    &line()?,
                    &PredefinedMenuItem::cut(app, None)?,
                    &PredefinedMenuItem::copy(app, None)?,
                    &PredefinedMenuItem::paste(app, None)?,
                    &PredefinedMenuItem::select_all(app, None)?,
                ],
            )?,
            &Submenu::with_items(
                app,
                "Window",
                true,
                &[
                    &PredefinedMenuItem::minimize(app, None)?,
                    &PredefinedMenuItem::maximize(app, None)?,
                    &PredefinedMenuItem::fullscreen(app, None)?,
                    &line()?,
                    &PredefinedMenuItem::close_window(app, None)?,
                ],
            )?,
        ],
    )
}

pub fn setup(app: &mut App) -> tauri::Result<()> {
    uploads::remove_abandoned(&app.path().app_cache_dir()?.join("saving"));
    answer_quit(app.handle());
    Ok(())
}

/// A double click, "Open With", or a file dropped on the icon, also when Rune is running already.
pub fn on_event(app: &AppHandle, event: RunEvent) {
    let RunEvent::Opened { urls } = event else {
        return;
    };
    let files = urls.iter().filter_map(|url| url.to_file_path().ok());
    if app.state::<Opened>().add(files) {
        let _ = app.emit("rune://files-opened", ());
    }
}
