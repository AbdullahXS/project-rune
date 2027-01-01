//! The whole surface the web layer can call. Binary data travels as raw IPC bodies, not JSON.

use std::borrow::Cow;
#[cfg(desktop)]
use std::path::Path;

use base64::{prelude::BASE64_STANDARD, Engine};
use tauri::{
    ipc::{InvokeBody, Request, Response},
    AppHandle, State,
};

use crate::{device, media::disk, secrets, store::Store};

const SECRET_NAMES: [&str; 1] = ["refresh-token"];

type Result<T> = std::result::Result<T, String>;

fn text(error: impl std::fmt::Display) -> String {
    error.to_string()
}

pub fn header<'a>(request: &'a Request<'_>, name: &str) -> Result<&'a str> {
    request
        .headers()
        .get(name)
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| format!("missing {name}"))
}

pub fn raw_body<'a>(request: &'a Request<'_>) -> Result<Cow<'a, [u8]>> {
    bytes_of(request.body())
}

/// Android's WebView cannot send bytes, only text: there they arrive as `{ "base64": "…" }`
/// (apps/studio/src/platform/desktop.ts).
fn bytes_of(body: &InvokeBody) -> Result<Cow<'_, [u8]>> {
    match body {
        InvokeBody::Raw(bytes) => Ok(Cow::Borrowed(bytes)),
        InvokeBody::Json(value) => value
            .get("base64")
            .and_then(|text| BASE64_STANDARD.decode(text.as_str()?).ok())
            .map(Cow::Owned)
            .ok_or_else(|| "expected a binary body".into()),
    }
}

/// Optional bytes on the wire: first byte 0 = nothing, 1 = the payload follows.
fn optional(bytes: Option<Vec<u8>>) -> Response {
    Response::new(match bytes {
        None => vec![0],
        Some(mut payload) => {
            payload.insert(0, 1);
            payload
        }
    })
}

/// A file on the wire: 1, name length (u32 LE), UTF-8 name, content. Nothing: a single 0.
#[cfg(desktop)]
pub fn frame_file(path: &Path, content: Vec<u8>) -> Vec<u8> {
    let name = path
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned();
    let mut out = Vec::with_capacity(5 + name.len() + content.len());
    out.push(1);
    out.extend((name.len() as u32).to_le_bytes());
    out.extend(name.as_bytes());
    out.extend(content);
    out
}

#[tauri::command(async)]
pub fn store_get(store: State<'_, Store>, collection: String, key: String) -> Result<Response> {
    store.get(&collection, &key).map(optional).map_err(text)
}

#[tauri::command(async)]
pub fn store_put(store: State<'_, Store>, request: Request<'_>) -> Result<()> {
    let collection = header(&request, "x-collection")?;
    let key = header(&request, "x-key")?;
    store
        .put(collection, key, &raw_body(&request)?)
        .map_err(disk)
}

#[tauri::command(async)]
pub fn store_delete(store: State<'_, Store>, collection: String, key: String) -> Result<()> {
    store.delete(&collection, &key).map_err(text)
}

#[tauri::command(async)]
pub fn store_keys(store: State<'_, Store>, collection: String) -> Result<Vec<String>> {
    store.keys(&collection).map_err(text)
}

/// Extensions come from the web layer, so they are limited to plain letters and digits.
#[cfg(desktop)]
fn clean_extensions(extensions: &[String]) -> Vec<String> {
    extensions
        .iter()
        .map(|e| e.trim_start_matches('.').to_ascii_lowercase())
        .filter(|e| !e.is_empty() && e.len() <= 10 && e.chars().all(|c| c.is_ascii_alphanumeric()))
        .collect()
}

/// Turn a suggested name into one that is safe on every system, of which Windows is the strictest.
pub fn clean_file_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| {
            if c.is_control() || r#"<>:"/\|?*"#.contains(c) {
                '-'
            } else {
                c
            }
        })
        .take(150)
        .collect();
    let cleaned = cleaned.trim_matches([' ', '.']);
    if cleaned.is_empty() {
        "untitled".into()
    } else {
        cleaned.into()
    }
}

/// The user picks the file; the web layer only ever sees its name and content. On phones the
/// WebView's own picker does this, which also offers the photos.
#[cfg(desktop)]
#[tauri::command(async)]
pub fn file_open(app: AppHandle, extensions: Vec<String>) -> Result<Response> {
    use tauri_plugin_dialog::DialogExt;
    let extensions = clean_extensions(&extensions);
    let filter: Vec<&str> = extensions.iter().map(String::as_str).collect();
    let mut dialog = app.dialog().file();
    if !filter.is_empty() {
        dialog = dialog.add_filter("Supported files", &filter);
    }
    let Some(picked) = dialog.blocking_pick_file() else {
        return Ok(Response::new(vec![0]));
    };
    let path = picked.into_path().map_err(text)?;
    let content = crate::opened::read_limited(&path).map_err(text)?;
    Ok(Response::new(frame_file(&path, content)))
}

pub fn decode_hex(hex: &str) -> Option<String> {
    if !hex.is_ascii() || !hex.len().is_multiple_of(2) || hex.len() > 4096 {
        return None;
    }
    let bytes = (0..hex.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&hex[i..i + 2], 16).ok())
        .collect::<Option<Vec<u8>>>()?;
    String::from_utf8(bytes).ok()
}

/// Next project file the system asked us to open, if any. Call until it returns nothing.
#[tauri::command(async)]
pub fn take_opened_files(app: AppHandle) -> Result<Response> {
    device::next_opened(&app).map(Response::new)
}

/// A piece of the file named last, where files are not handed over whole.
#[cfg(mobile)]
#[tauri::command(async)]
pub fn opened_read(app: AppHandle, offset: u64, length: usize) -> Result<Response> {
    device::read_opened(&app, offset, length).map(Response::new)
}

fn known(name: &str) -> Result<&str> {
    if !SECRET_NAMES.contains(&name) {
        return Err("unknown secret".into());
    }
    Ok(name)
}

#[tauri::command(async)]
pub fn secret_get(name: String) -> Result<Option<String>> {
    secrets::get(known(&name)?)
}

#[tauri::command(async)]
pub fn secret_set(name: String, value: String) -> Result<()> {
    secrets::set(known(&name)?, &value)
}

#[tauri::command(async)]
pub fn secret_delete(name: String) -> Result<()> {
    secrets::delete(known(&name)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn file_names_cannot_escape_the_chosen_folder() {
        assert_eq!(clean_file_name("../../evil.rune"), "-..-evil.rune");
        assert_eq!(clean_file_name("C:\\x|y?.zip"), "C--x-y-.zip");
        assert_eq!(clean_file_name(" .. "), "untitled");
        assert_eq!(clean_file_name("Café.rune"), "Café.rune");
    }

    #[test]
    fn extensions_are_plain() {
        let input = [".rune", "PNG", "*", "a/b", ""].map(String::from);
        assert_eq!(clean_extensions(&input), ["rune", "png"]);
    }

    #[test]
    fn bytes_arrive_as_they_are_or_as_text() {
        let bytes = |body| bytes_of(&body).map(Cow::into_owned);
        assert_eq!(bytes(InvokeBody::Raw(vec![0, 255])).unwrap(), [0, 255]);
        let text = serde_json::json!({ "base64": "AP8=" });
        assert_eq!(bytes(InvokeBody::Json(text)).unwrap(), [0, 255]);
        for bad in [
            serde_json::json!({}),
            serde_json::json!({ "base64": "?" }),
            serde_json::json!({ "base64": 1 }),
        ] {
            assert!(bytes(InvokeBody::Json(bad)).is_err());
        }
    }

    #[test]
    fn hex_names_decode_or_fail_cleanly() {
        assert_eq!(decode_hex("436166c3a9").unwrap(), "Café");
        for bad in ["4", "zz", "ff", "é1"] {
            assert!(decode_hex(bad).is_none(), "{bad}");
        }
    }

    #[test]
    fn frames_carry_name_and_content() {
        let f = frame_file(Path::new("/x/a.rune"), vec![7, 8]);
        assert_eq!(f, [&[1, 6, 0, 0, 0][..], b"a.rune", &[7, 8]].concat());
    }

    #[test]
    fn unknown_secret_names_are_refused() {
        assert!(known("anything-else").is_err());
        assert!(secret_get("anything-else".into()).is_err());
    }
}
