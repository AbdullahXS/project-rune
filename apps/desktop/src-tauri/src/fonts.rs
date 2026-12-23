//! The fonts designs start from, answered at Google's own path so the page only swaps the address.
//! `scripts/fetch-fonts.mjs` fills the `fonts` folder. Any page may read them, as with Google's.

use std::{
    collections::{BTreeMap, BTreeSet},
    path::Path,
    sync::LazyLock,
};

use tauri::http::{header, Response, StatusCode, Uri};

pub const SCHEME: &str = "rune-fonts";
const ORIGIN: &str = "http://rune-fonts.localhost/";
const GOOGLE: &str = "https://fonts.googleapis.com/css2";

/// Family, weight, `@font-face` rules. A source without `https:` is a file in the folder.
type Index = BTreeMap<String, BTreeMap<u16, String>>;
static INDEX: LazyLock<Index> =
    LazyLock::new(|| serde_json::from_str(include_str!("../fonts/index.json")).unwrap_or_default());

fn decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut at = 0;
    while at < bytes.len() {
        let hex = (bytes[at] == b'%')
            .then(|| text.get(at + 1..at + 3))
            .flatten()
            .and_then(|pair| u8::from_str_radix(pair, 16).ok());
        out.push(hex.unwrap_or(if bytes[at] == b'+' { b' ' } else { bytes[at] }));
        at += if hex.is_some() { 3 } else { 1 };
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// The stylesheet for `family=Name:wght@400;700&family=…`.
fn stylesheet(query: &str) -> String {
    let mut own = String::new();
    let mut elsewhere = Vec::new();
    for part in query.split('&') {
        let Some(value) = part.strip_prefix("family=") else {
            continue;
        };
        let text = decode(value);
        let (family, weights) = text.split_once(":wght@").unwrap_or((&text, "400"));
        let Some(known) = INDEX.get(family) else {
            if value
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || "+:@;,.%-".contains(c))
            {
                elsewhere.push(part);
            }
            continue;
        };
        let wanted: BTreeSet<u16> = weights.split(';').filter_map(|w| w.parse().ok()).collect();
        let mut found = known.iter().filter(|(w, _)| wanted.contains(w)).peekable();
        if found.peek().is_some() {
            found.for_each(|(_, css)| own.push_str(css));
        } else {
            known.values().for_each(|css| own.push_str(css));
        }
    }
    let own = own
        .replace("url(https://", "url\u{0}")
        .replace("url(", &format!("url({ORIGIN}"))
        .replace("url\u{0}", "url(https://");
    if elsewhere.is_empty() {
        return own;
    }
    let rest = elsewhere.join("&");
    format!("@import url(\"{GOOGLE}?{rest}&display=swap\");{own}")
}

pub fn respond(uri: &Uri, folder: &Path) -> Response<Vec<u8>> {
    let name = uri.path().trim_start_matches('/');
    let file = || {
        let plain = name
            .strip_suffix(".woff2")?
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-');
        plain
            .then(|| std::fs::read(folder.join(name)).ok())
            .flatten()
    };
    let (status, kind, body) = if name == "css2" {
        let css = stylesheet(uri.query().unwrap_or_default());
        (StatusCode::OK, "text/css; charset=utf-8", css.into_bytes())
    } else if let Some(bytes) = file() {
        (StatusCode::OK, "font/woff2", bytes)
    } else {
        (StatusCode::NOT_FOUND, "text/plain", Vec::new())
    };
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, kind)
        .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .body(body)
        .expect("static headers are valid")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder() -> std::path::PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR")).join("fonts")
    }
    fn get(uri: &str) -> Response<Vec<u8>> {
        respond(&uri.parse().unwrap(), &folder())
    }

    #[test]
    fn every_file_the_index_names_is_there() {
        assert!(INDEX.len() > 30);
        for css in INDEX.values().flat_map(|weights| weights.values()) {
            for source in css.split("url(").skip(1) {
                let name = source.split(')').next().unwrap();
                assert!(
                    name.starts_with("https://") || folder().join(name).is_file(),
                    "{name}"
                );
            }
        }
    }

    #[test]
    fn answers_with_the_weights_asked_for() {
        let css = String::from_utf8(
            get("http://rune-fonts.localhost/css2?family=DM+Sans:wght@400;700&display=swap")
                .into_body(),
        )
        .unwrap();
        assert!(css.contains("font-weight: 400") && css.contains("font-weight: 700"));
        assert!(!css.contains("font-weight: 500") && !css.contains("@import"));
        let local = css.split(ORIGIN).nth(1).unwrap().split(')').next().unwrap();
        let file = get(&format!("{ORIGIN}{local}"));
        assert!(file.body().starts_with(b"wOF2"));
        assert_eq!(file.headers()[header::ACCESS_CONTROL_ALLOW_ORIGIN], "*");
    }

    #[test]
    fn points_to_google_for_other_families_without_letting_text_escape() {
        let css = stylesheet("family=Lobster:wght@400&family=Inter:wght@400&display=swap");
        assert!(css.starts_with(
            "@import url(\"https://fonts.googleapis.com/css2?family=Lobster:wght@400&display=swap\");"
        ));
        assert!(!stylesheet("family=x\");body{}").contains("body"));
    }

    #[test]
    fn serves_nothing_else() {
        for path in [
            "index.json",
            "../tauri.conf.json",
            "..%2Fx.woff2",
            "a/b.woff2",
            "",
        ] {
            assert_eq!(
                get(&format!("{ORIGIN}{path}")).status(),
                StatusCode::NOT_FOUND,
                "{path}"
            );
        }
    }
}
