//! Where extensions run in the desktop app: the web's frame page under the web's policy, from an
//! origin of its own. The app's own policy stays strict and only allows framing this one.

use tauri::http::{header, Response, StatusCode};

pub const SCHEME: &str = "rune-ext";
const PATH: &str = "/extension-frame.html";
const PAGE: &str = include_str!("../../../studio/public/extension-frame.html");
const CADDYFILE: &str = include_str!("../../../../infrastructure/Caddyfile");

/// The web server's header, with the app's origins as the only ones that may frame the page.
fn policy() -> String {
    let parents = if cfg!(debug_assertions) {
        "http://tauri.localhost tauri://localhost http://localhost:5173"
    } else {
        "http://tauri.localhost tauri://localhost"
    };
    CADDYFILE
        .split_once("handle /extension-frame.html {")
        .and_then(|(_, block)| block.split_once("header Content-Security-Policy \""))
        .and_then(|(_, rest)| rest.split_once('"'))
        .map(|(policy, _)| policy)
        .expect("infrastructure/Caddyfile has the extension frame policy")
        .replace(
            "frame-ancestors 'self'",
            &format!("frame-ancestors {parents}"),
        )
}

pub fn respond(path: &str) -> Response<Vec<u8>> {
    let builder = Response::builder().header(header::X_CONTENT_TYPE_OPTIONS, "nosniff");
    let response = if path == PATH {
        builder
            .header(header::CONTENT_TYPE, "text/html; charset=utf-8")
            .header(header::CONTENT_SECURITY_POLICY, policy())
            .body(PAGE.as_bytes().to_vec())
    } else {
        builder.status(StatusCode::NOT_FOUND).body(Vec::new())
    };
    response.expect("static headers are valid")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serves_only_the_frame_page_under_the_sandbox_policy() {
        let response = respond(PATH);
        assert_eq!(response.status(), StatusCode::OK);
        let policy = response.headers()[header::CONTENT_SECURITY_POLICY]
            .to_str()
            .unwrap();
        for part in [
            "sandbox allow-scripts;",
            "default-src 'none'",
            "connect-src 'none'",
            "form-action 'none'",
            "frame-ancestors http://tauri.localhost",
        ] {
            assert!(policy.contains(part), "{part}");
        }
        assert!(!policy.contains("allow-same-origin") && !policy.contains("'self'"));
        for path in ["/", "/index.html", "/../extension-frame.html"] {
            assert_eq!(respond(path).status(), StatusCode::NOT_FOUND, "{path}");
        }
    }

    #[test]
    fn the_app_policy_frames_it_without_loosening_scripts() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let csp = config["app"]["security"]["csp"].as_str().unwrap();
        // WebAssembly, and no code from text (ADR-0026).
        assert!(
            csp.contains("script-src 'self' 'wasm-unsafe-eval';"),
            "{csp}"
        );
        assert!(csp.contains("frame-src 'self' blob: http://rune-ext.localhost rune-ext:;"));
    }
}
