//! The editor window, and the one window it may open for its panels (ADR-0030). The second window
//! is granted no capability and may not leave the empty page: everything in it is drawn and run by
//! the editor window. Being of the same origin, it is no boundary against the editor's own code.

use std::time::Duration;

use tauri::webview::{NewWindowFeatures, NewWindowResponse};
use tauri::{
    App, AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder, Window, WindowEvent,
};

use crate::films::Films;

const MAIN: &str = "main";
const PANELS: &str = "panels";

/// A monitor in logical pixels: left, top, width, height.
type Area = (f64, f64, f64, f64);

/// Whether enough of a window's title bar would be on a monitor to take hold of it.
fn reachable(x: f64, y: f64, width: f64, monitors: &[Area]) -> bool {
    monitors.iter().any(|&(left, top, wide, high)| {
        (x + width).min(left + wide) - x.max(left) >= 100.0
            && y >= top - 8.0
            && y < top + high - 40.0
    })
}

fn monitors(app: &AppHandle) -> Vec<Area> {
    let list = app.available_monitors().unwrap_or_default();
    list.iter()
        .map(|m| {
            let scale = m.scale_factor();
            let at = m.position().to_logical::<f64>(scale);
            let size = m.size().to_logical::<f64>(scale);
            (at.x, at.y, size.width, size.height)
        })
        .collect()
}

fn open(app: &AppHandle, url: &str, features: NewWindowFeatures) -> NewWindowResponse<tauri::Wry> {
    // Only the empty page the editor draws into, and only one of it. Links go through the opener.
    if url != "about:blank" || app.get_webview_window(PANELS).is_some() {
        return NewWindowResponse::Deny;
    }
    let Ok(blank) = "about:blank".parse() else {
        return NewWindowResponse::Deny;
    };
    // A place on a monitor that has gone is given up.
    let lost = features.position().is_some_and(|at| {
        let width = features.size().map_or(960.0, |s| s.width);
        !reachable(at.x, at.y, width, &monitors(app))
    });
    let mut window = WebviewWindowBuilder::new(app, PANELS, WebviewUrl::External(blank))
        .title("Rune Panels")
        .inner_size(960.0, 720.0)
        .min_inner_size(420.0, 320.0)
        .disable_drag_drop_handler()
        .on_navigation(|url| url.as_str() == "about:blank")
        .window_features(features);
    if lost {
        window = window.center();
    }
    match window.build() {
        Ok(window) => NewWindowResponse::Create { window },
        Err(_) => NewWindowResponse::Deny,
    }
}

/// Builds the editor window from tauri.conf.json, able to open the panels window.
pub fn editor_window(app: &App) -> tauri::Result<()> {
    let windows = &app.config().app.windows;
    let Some(config) = windows.iter().find(|w| w.label == MAIN) else {
        return Err(tauri::Error::WindowNotFound);
    };
    let handle = app.handle().clone();
    let films = handle.clone();
    WebviewWindowBuilder::from_config(app.handle(), config)?
        .on_new_window(move |url, features| open(&handle, url.as_str(), features))
        .on_web_resource_request(move |_, page| films.state::<Films>().allow(page))
        .build()?;
    Ok(())
}

pub fn on_window_event(window: &Window, event: &WindowEvent) {
    match (window.label(), event) {
        // The editor takes back the panels, and what was being typed, before the window goes.
        (PANELS, WindowEvent::CloseRequested { api, .. }) => {
            api.prevent_close();
            let _ = window.emit_to(MAIN, "rune://panels-closing", ());
            let window = window.clone();
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_millis(500));
                let _ = window.destroy();
            });
        }
        // Rune ends with its editor window.
        (MAIN, WindowEvent::Destroyed) => {
            if let Some(panels) = window.app_handle().get_webview_window(PANELS) {
                let _ = panels.destroy();
            }
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::reachable;

    #[test]
    fn a_place_is_kept_only_where_a_monitor_is() {
        let one = [(0.0, 0.0, 1920.0, 1080.0)];
        let two = [(0.0, 0.0, 1920.0, 1080.0), (1920.0, 0.0, 1920.0, 1080.0)];
        assert!(reachable(2000.0, 100.0, 900.0, &two));
        assert!(!reachable(2000.0, 100.0, 900.0, &one));
        assert!(!reachable(100.0, -400.0, 900.0, &one));
        assert!(reachable(-700.0, 0.0, 900.0, &one));
    }
}
