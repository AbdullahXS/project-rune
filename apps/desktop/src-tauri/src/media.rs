//! Commands for files that move in pieces: stored footage and sound, and large saved files.

use tauri::{
    ipc::{Request, Response},
    AppHandle, State,
};

use crate::{
    commands::{clean_file_name, decode_hex, header, raw_body},
    device,
    store::Store,
    uploads::{read_range, Uploads},
};

type Result<T> = std::result::Result<T, String>;

pub fn disk(error: std::io::Error) -> String {
    if error.kind() == std::io::ErrorKind::StorageFull {
        "There is not enough free space on this device to store this file.".into()
    } else {
        error.to_string()
    }
}

pub const NOT_THERE: &str = "The folder of this file is not there.";

/// Why the file could not be written, for a person. The file is then as it was.
pub fn refused(error: std::io::Error) -> String {
    // Windows says that a file is in use, and that a disk was taken out, in numbers of its own.
    const IN_USE: [i32; 2] = [32, 33];
    const GONE: [i32; 6] = [3, 15, 21, 55, 433, 1167];
    let is = |numbers: &[i32]| {
        cfg!(windows) && error.raw_os_error().is_some_and(|n| numbers.contains(&n))
    };
    if is(&IN_USE) {
        "Another program has this file open.".into()
    } else if is(&GONE) || error.kind() == std::io::ErrorKind::NotFound {
        NOT_THERE.into()
    } else if matches!(
        error.kind(),
        std::io::ErrorKind::PermissionDenied | std::io::ErrorKind::ReadOnlyFilesystem
    ) {
        "Rune may not write here. The file or its folder is read-only, or in use.".into()
    } else {
        disk(error)
    }
}

#[tauri::command(async)]
pub fn media_begin(store: State<'_, Store>, uploads: State<'_, Uploads>) -> Result<u64> {
    let dir = store.dir("media").map_err(disk)?;
    uploads.begin(&dir, None).map_err(disk)
}

#[tauri::command(async)]
pub fn media_commit(
    store: State<'_, Store>,
    uploads: State<'_, Uploads>,
    id: u64,
    key: String,
) -> Result<()> {
    match store.path("media", &key) {
        Ok(path) => uploads.commit(id, Some(path)).map(|_| ()).map_err(disk),
        Err(error) => {
            uploads.abort(id);
            Err(disk(error))
        }
    }
}

#[tauri::command(async)]
pub fn media_size(store: State<'_, Store>, key: String) -> Result<Option<u64>> {
    let path = store.path("media", &key).map_err(disk)?;
    match std::fs::metadata(path) {
        Ok(meta) => Ok(Some(meta.len())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(disk(e)),
    }
}

#[tauri::command(async)]
pub fn media_read(
    store: State<'_, Store>,
    key: String,
    offset: u64,
    length: usize,
) -> Result<Response> {
    let path = store.path("media", &key).map_err(disk)?;
    read_range(&path, offset, length)
        .map(Response::new)
        .map_err(disk)
}

/// Begins a file outside Rune's own folder; nothing when the person cancels.
#[tauri::command(async)]
pub fn save_begin(
    app: AppHandle,
    uploads: State<'_, Uploads>,
    request: Request<'_>,
) -> Result<Option<u64>> {
    // Header values are ASCII, so the name arrives as hex-encoded UTF-8.
    let name = decode_hex(header(&request, "x-name")?).ok_or("bad file name")?;
    device::begin_save(&app, &uploads, &clean_file_name(&name))
}

/// False when the person cancels now: phones ask where to save at the end.
#[tauri::command(async)]
pub fn save_commit(app: AppHandle, uploads: State<'_, Uploads>, id: u64) -> Result<bool> {
    device::finish_save(&app, &uploads, id)
}

/// Goes to the end. `x-at` replaces bytes that are already written instead (the head of a film, whose
/// lengths are only known when it is finished), and `x-restart: 1` begins the file again.
#[tauri::command(async)]
pub fn upload_append(uploads: State<'_, Uploads>, request: Request<'_>) -> Result<()> {
    let id = header(&request, "x-id")?.parse().map_err(|_| "bad id")?;
    let given = |name| request.headers().get(name).map(|v| v.as_bytes());
    let place = place(given("x-at"), given("x-restart"))?;
    let bytes = raw_body(&request)?;
    match place {
        Place::End => uploads.append(id, &bytes),
        Place::At(at) => uploads.write_at(id, at, &bytes),
        Place::Restart => uploads.restart(id, &bytes),
    }
    .map_err(refused)
}

#[derive(Debug, PartialEq)]
enum Place {
    End,
    At(u64),
    Restart,
}

fn place(at: Option<&[u8]>, restart: Option<&[u8]>) -> Result<Place> {
    match (at, restart) {
        (None, None) => Ok(Place::End),
        (None, Some(b"1")) => Ok(Place::Restart),
        // Digits only: Rust itself would also take "+5".
        (Some(at), None) => std::str::from_utf8(at)
            .ok()
            .filter(|text| text.bytes().all(|b| b.is_ascii_digit()))
            .and_then(|text| text.parse().ok())
            .map(Place::At)
            .ok_or_else(|| "bad position".into()),
        _ => Err("bad restart".into()),
    }
}

#[tauri::command(async)]
pub fn upload_abort(uploads: State<'_, Uploads>, id: u64) {
    uploads.abort(id);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_piece_goes_to_the_end_to_a_plain_number_or_to_a_new_start() {
        assert_eq!(place(None, None), Ok(Place::End));
        assert_eq!(place(Some(b"0"), None), Ok(Place::At(0)));
        let far = Some(&b"4294967300"[..]);
        assert_eq!(place(far, None), Ok(Place::At(4_294_967_300)));
        for bad in [
            &b""[..],
            b"-1",
            b"+1",
            b" 1",
            b"1.5",
            b"0x10",
            b"1e3",
            b"\xff",
            b"18446744073709551616",
        ] {
            assert!(place(Some(bad), None).is_err(), "{bad:?}");
        }
        assert_eq!(place(None, Some(b"1")), Ok(Place::Restart));
        for bad in [&b""[..], b"0", b"true", b"11"] {
            assert!(place(None, Some(bad)).is_err(), "{bad:?}");
        }
        assert!(place(Some(b"0"), Some(b"1")).is_err());
    }
}
