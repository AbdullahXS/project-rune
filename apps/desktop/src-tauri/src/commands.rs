//! The whole surface the web layer can call. Binary data travels as raw IPC bodies, not JSON.

use std::path::Path;

use tauri::{
    ipc::{InvokeBody, Request, Response},
    AppHandle, State,
};
use tauri_plugin_dialog::DialogExt;

use crate::{
    opened::{read_limited, Opened},
    store::{write_atomic, Store},
};

const SECRET_SERVICE: &str = "dev.rune.desktop";
const SECRET_NAMES: [&str; 1] = ["refresh-token"];

type Result<T> = std::result::Result<T, String>;

fn text(error: impl std::fmt::Display) -> String {
    error.to_string()
}

fn header<'a>(request: &'a Request<'_>, name: &str) -> Result<&'a str> {
    request
        .headers()
        .get(name)
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| format!("missing {name}"))
}

fn raw_body<'a>(request: &'a Request<'_>) -> Result<&'a [u8]> {
    match request.body() {
        InvokeBody::Raw(bytes) => Ok(bytes),
        InvokeBody::Json(_) => Err("expected a binary body".into()),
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
fn frame_file(path: &Path, content: Vec<u8>) -> Vec<u8> {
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
        .put(collection, key, raw_body(&request)?)
        .map_err(text)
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
fn clean_extensions(extensions: &[String]) -> Vec<String> {
    extensions
        .iter()
        .map(|e| e.trim_start_matches('.').to_ascii_lowercase())
        .filter(|e| !e.is_empty() && e.len() <= 10 && e.chars().all(|c| c.is_ascii_alphanumeric()))
        .collect()
}

/// Turn a suggested name into a safe Windows file name.
fn clean_file_name(name: &str) -> String {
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

/// The user picks the file; the web layer only ever sees its name and content.
#[tauri::command(async)]
pub fn file_open(app: AppHandle, extensions: Vec<String>) -> Result<Response> {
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
    let content = read_limited(&path).map_err(text)?;
    Ok(Response::new(frame_file(&path, content)))
}

/// Returns false when the user cancels.
#[tauri::command(async)]
pub fn file_save(app: AppHandle, request: Request<'_>) -> Result<bool> {
    // Header values are ASCII, so the name arrives as hex-encoded UTF-8.
    let name = decode_hex(header(&request, "x-name")?).ok_or("bad file name")?;
    let name = clean_file_name(&name);
    let mut dialog = app.dialog().file().set_file_name(&name);
    if let Some(ext) = Path::new(&name).extension().and_then(|e| e.to_str()) {
        dialog = dialog.add_filter(ext.to_uppercase(), &[ext]);
    }
    let Some(picked) = dialog.blocking_save_file() else {
        return Ok(false);
    };
    let path = picked.into_path().map_err(text)?;
    write_atomic(&path, raw_body(&request)?).map_err(text)?;
    Ok(true)
}

fn decode_hex(hex: &str) -> Option<String> {
    if !hex.is_ascii() || !hex.len().is_multiple_of(2) || hex.len() > 4096 {
        return None;
    }
    let bytes = (0..hex.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&hex[i..i + 2], 16).ok())
        .collect::<Option<Vec<u8>>>()?;
    String::from_utf8(bytes).ok()
}

/// Next project file Windows asked us to open, if any. Call until it returns nothing.
#[tauri::command(async)]
pub fn take_opened_files(opened: State<'_, Opened>) -> Result<Response> {
    let Some(path) = opened.pop() else {
        return Ok(Response::new(vec![0]));
    };
    let content = read_limited(&path).map_err(text)?;
    Ok(Response::new(frame_file(&path, content)))
}

fn secret(name: &str) -> Result<keyring::Entry> {
    if !SECRET_NAMES.contains(&name) {
        return Err("unknown secret".into());
    }
    keyring::Entry::new(SECRET_SERVICE, name).map_err(text)
}

#[tauri::command(async)]
pub fn secret_get(name: String) -> Result<Option<String>> {
    match secret(&name)?.get_password() {
        Ok(value) => Ok(Some(value)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(text(e)),
    }
}

#[tauri::command(async)]
pub fn secret_set(name: String, value: String) -> Result<()> {
    secret(&name)?.set_password(&value).map_err(text)
}

#[tauri::command(async)]
pub fn secret_delete(name: String) -> Result<()> {
    match secret(&name)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(text(e)),
    }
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
        assert!(secret("anything-else").is_err());
    }
}
