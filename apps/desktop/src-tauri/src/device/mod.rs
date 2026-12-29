//! What is not the same on every system (ADR-0037). The rest of Rune asks here and does not look at
//! the system itself; where the web layer has to know, it reads `window.__RUNE_DEVICE__`.

#[cfg(desktop)]
mod computer;
#[cfg(target_os = "macos")]
mod mac;
#[cfg(mobile)]
mod phone;
#[cfg(windows)]
mod windows;

#[cfg(desktop)]
pub use computer::{begin_save, finish_save, first_folder, font, next_opened, open_editor};
#[cfg(target_os = "macos")]
pub use mac::{on_event, plugins, setup};
#[cfg(mobile)]
pub use phone::{
    begin_save, finish_save, font, next_opened, on_event, open_editor, plugins, read_opened, setup,
};
#[cfg(windows)]
pub use windows::{on_event, plugins, service_port, setup};

use serde::Serialize;
use tauri::{
    plugin::{Builder, TauriPlugin},
    Runtime,
};

/// Only Windows has a workspace on the computer itself.
#[cfg(not(windows))]
pub fn service_port(_app: &tauri::App) -> Option<u16> {
    None
}

/// The largest file taken from outside.
pub const MAX_OPEN_BYTES: u64 = 512 * 1024 * 1024;

/// What the web layer may count on. The names are those in apps/studio/src/platform/device.ts.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Offers {
    system: &'static str,
    /// Rune's own service, for work with clients and jobs without a server.
    service: bool,
    /// New versions from within Rune.
    updates: bool,
    /// Windows that can be closed, and a second one for the panels.
    windows: bool,
}

const OFFERS: Offers = Offers {
    system: if cfg!(windows) {
        "windows"
    } else if cfg!(target_os = "macos") {
        "macos"
    } else if cfg!(target_os = "ios") {
        "ios"
    } else {
        "android"
    },
    service: cfg!(windows),
    updates: cfg!(windows),
    windows: cfg!(desktop),
};

/// Tells the page before it loads, so that nothing is shown that is not there.
pub fn plugin<R: Runtime>() -> TauriPlugin<R> {
    let offers = serde_json::to_string(&OFFERS).expect("plain values");
    Builder::new("device")
        .js_init_script(format!("window.__RUNE_DEVICE__={offers};"))
        .build()
}

fn text(error: impl std::fmt::Display) -> String {
    error.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_page_learns_what_there_is() {
        let offers = serde_json::to_value(OFFERS).unwrap();
        let here = |name: &str| offers[name].as_bool().unwrap();
        assert_eq!(offers["system"] == "windows", cfg!(windows));
        assert_eq!(here("service"), cfg!(windows));
        assert_eq!(here("updates"), cfg!(windows));
        assert!(here("windows"));
    }
}
