//! What Windows keeps about an app: registry, shortcuts, running programs.
use std::ffi::OsStr;
use std::io;
use std::os::windows::ffi::OsStrExt;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use windows::core::{Interface, BOOL, PCWSTR, PWSTR};
use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM, WPARAM};
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, IPersistFile, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED,
};
use windows::Win32::System::ProcessStatus::EnumProcesses;
use windows::Win32::System::Registry::{
    RegDeleteTreeW, RegGetValueW, RegSetKeyValueW, HKEY, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE,
    REG_DWORD, REG_SZ, RRF_RT_REG_SZ,
};
use windows::Win32::System::Threading::{
    OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
};
use windows::Win32::UI::Shell::{
    IShellLinkW, SHChangeNotify, ShellLink, SHCNE_ASSOCCHANGED, SHCNF_IDLIST,
};
use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GetWindowThreadProcessId, IsWindowVisible, PostMessageW, WM_CLOSE,
};

pub fn wide(text: impl AsRef<OsStr>) -> Vec<u16> {
    text.as_ref().encode_wide().chain([0]).collect()
}

const UNINSTALL: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\Rune";
const EXTENSION: &str = r"Software\Classes\.rune";
const PROJECT: &str = "Rune project";

fn read(root: HKEY, key: &str, name: &str) -> Option<String> {
    let (key, name) = (wide(key), wide(name));
    let mut text = vec![0u16; 2048];
    let mut size = (text.len() * 2) as u32;
    // SAFETY: all pointers are to live buffers and `size` is that of `text` in bytes.
    let r = unsafe {
        let (key, name) = (PCWSTR(key.as_ptr()), PCWSTR(name.as_ptr()));
        RegGetValueW(
            root,
            key,
            name,
            RRF_RT_REG_SZ,
            None,
            Some(text.as_mut_ptr().cast()),
            Some(&mut size),
        )
    };
    r.is_ok()
        .then(|| String::from_utf16_lossy(&text[..(size as usize / 2).saturating_sub(1)]))
}

/// The folder of the Rune that Windows lists. The installer of the first alphas put it in quotes.
pub fn installed_at() -> Option<PathBuf> {
    let folder = read(HKEY_CURRENT_USER, UNINSTALL, "InstallLocation")?;
    let folder = folder.trim_matches('"').trim_end_matches('\\');
    (!folder.is_empty()).then(|| PathBuf::from(folder))
}

fn write(
    key: &str,
    name: &str,
    kind: windows::Win32::System::Registry::REG_VALUE_TYPE,
    data: &[u8],
) -> io::Result<()> {
    let (key, name) = (wide(key), wide(name));
    // SAFETY: the buffers outlive the call; the length is that of `data`.
    unsafe {
        let (key, name) = (PCWSTR(key.as_ptr()), PCWSTR(name.as_ptr()));
        RegSetKeyValueW(
            HKEY_CURRENT_USER,
            key,
            name,
            kind.0,
            Some(data.as_ptr().cast()),
            data.len() as u32,
        )
    }
    .ok()
    .map_err(io::Error::from)
}
fn text(key: &str, name: &str, value: &str) -> io::Result<()> {
    let bytes: Vec<u8> = wide(value).iter().flat_map(|c| c.to_le_bytes()).collect();
    write(key, name, REG_SZ, &bytes)
}
fn number(key: &str, name: &str, value: u32) -> io::Result<()> {
    write(key, name, REG_DWORD, &value.to_le_bytes())
}
fn delete(key: &str) {
    let key = wide(key);
    // SAFETY: a live, terminated string. A key that is not there is as good as deleted.
    _ = unsafe { RegDeleteTreeW(HKEY_CURRENT_USER, PCWSTR(key.as_ptr())) };
}

/// Tells Windows about Rune: the list of apps, `.rune` files and the Start menu.
pub fn register(app: &Path, version: &str, size: u64) -> io::Result<()> {
    let exe = app.join("rune.exe").display().to_string();
    let remove = app.join("uninstall.exe").display().to_string();
    text(UNINSTALL, "DisplayName", "Rune")?;
    text(UNINSTALL, "DisplayVersion", version)?;
    text(UNINSTALL, "DisplayIcon", &exe)?;
    text(UNINSTALL, "Publisher", "Rune")?;
    text(UNINSTALL, "InstallLocation", &app.display().to_string())?;
    text(
        UNINSTALL,
        "UninstallString",
        &format!("\"{remove}\" --uninstall"),
    )?;
    text(
        UNINSTALL,
        "QuietUninstallString",
        &format!("\"{remove}\" --uninstall /S"),
    )?;
    number(UNINSTALL, "EstimatedSize", (size / 1024) as u32)?;
    number(UNINSTALL, "NoModify", 1)?;
    number(UNINSTALL, "NoRepair", 1)?;

    let project = format!(r"Software\Classes\{PROJECT}");
    text(&project, "", PROJECT)?;
    text(&format!(r"{project}\DefaultIcon"), "", &format!("{exe},0"))?;
    text(
        &format!(r"{project}\shell\open\command"),
        "",
        &format!("\"{exe}\" \"%1\""),
    )?;
    text(EXTENSION, "", PROJECT)?;
    changed();
    shortcut(&app.join("rune.exe"), app).map_err(io::Error::from)
}

pub fn unregister() {
    delete(UNINSTALL);
    delete(&format!(r"Software\Classes\{PROJECT}"));
    // Another program may have taken the files over since.
    if read(HKEY_CURRENT_USER, EXTENSION, "").is_some_and(|v| v.is_empty() || v == PROJECT) {
        delete(EXTENSION);
    }
    if let Some(link) = link() {
        _ = std::fs::remove_file(link);
    }
    changed();
}

fn changed() {
    // SAFETY: this event takes no items.
    unsafe { SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, None, None) };
}

fn link() -> Option<PathBuf> {
    let menu = PathBuf::from(std::env::var_os("APPDATA")?);
    Some(menu.join(r"Microsoft\Windows\Start Menu\Programs\Rune.lnk"))
}

fn shortcut(exe: &Path, folder: &Path) -> windows::core::Result<()> {
    let Some(link) = link() else { return Ok(()) };
    let (exe, folder, link) = (wide(exe), wide(folder), wide(link));
    // SAFETY: COM is started on this thread; the strings outlive the calls.
    unsafe {
        _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let made: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
        made.SetPath(PCWSTR(exe.as_ptr()))?;
        made.SetWorkingDirectory(PCWSTR(folder.as_ptr()))?;
        made.cast::<IPersistFile>()?
            .Save(PCWSTR(link.as_ptr()), true)
    }
}

/// WebView2, which draws Rune's window, is part of Windows 11 and of most of Windows 10.
pub fn has_webview() -> bool {
    const CLIENT: &str = r"Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}";
    [
        (
            HKEY_LOCAL_MACHINE,
            format!(r"SOFTWARE\WOW6432Node\{CLIENT}"),
        ),
        (HKEY_CURRENT_USER, format!(r"Software\{CLIENT}")),
    ]
    .iter()
    .any(|(root, key)| read(*root, key, "pv").is_some_and(|v| !v.is_empty() && v != "0.0.0.0"))
}

/// The programs running from this folder, without this one.
fn running(folder: &Path) -> Vec<u32> {
    let folder = format!("{}\\", folder.display()).to_lowercase();
    let mut ids = vec![0u32; 4096];
    let mut size = 0;
    // SAFETY: the size is that of the buffer.
    if unsafe { EnumProcesses(ids.as_mut_ptr(), (ids.len() * 4) as u32, &mut size) }.is_err() {
        return vec![];
    }
    ids.truncate(size as usize / 4);
    ids.retain(|&id| id != std::process::id() && image(id).is_some_and(|p| p.starts_with(&folder)));
    ids
}

fn image(id: u32) -> Option<String> {
    let mut name = [0u16; 1024];
    let mut length = name.len() as u32;
    // SAFETY: the handle is closed below; the length is that of the buffer.
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, id).ok()?;
        let r = QueryFullProcessImageNameW(
            process,
            PROCESS_NAME_WIN32,
            PWSTR(name.as_mut_ptr()),
            &mut length,
        );
        _ = CloseHandle(process);
        r.ok()?;
    }
    Some(String::from_utf16_lossy(&name[..length as usize]).to_lowercase())
}

/// Closes Rune the way its close button does, so that it saves first.
pub fn close_running(folder: &Path) -> io::Result<()> {
    let ids = running(folder);
    if ids.is_empty() {
        return Ok(());
    }
    unsafe extern "system" fn ask(window: HWND, ids: LPARAM) -> BOOL {
        // SAFETY: `ids` is the vector below, alive during EnumWindows.
        unsafe {
            let ids = &*(ids.0 as *const Vec<u32>);
            let mut id = 0;
            GetWindowThreadProcessId(window, Some(&mut id));
            if ids.contains(&id) && IsWindowVisible(window).as_bool() {
                _ = PostMessageW(Some(window), WM_CLOSE, WPARAM(0), LPARAM(0));
            }
        }
        true.into()
    }
    // SAFETY: the callback only runs during this call.
    _ = unsafe { EnumWindows(Some(ask), LPARAM(&ids as *const _ as isize)) };
    let end = Instant::now() + Duration::from_secs(30);
    while !running(folder).is_empty() {
        if Instant::now() > end {
            return Err(io::Error::other(
                "Rune is still open. Close it and try again.",
            ));
        }
        std::thread::sleep(Duration::from_millis(150));
    }
    Ok(())
}
