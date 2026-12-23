//! Windows' own dialogs: they follow its language, contrast, scaling and screen readers.
use std::io;
use std::os::windows::ffi::OsStringExt;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;

use windows::core::{HRESULT, PCWSTR};
use windows::Win32::Foundation::{HWND, LPARAM, S_FALSE, S_OK, WPARAM};
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CoTaskMemFree, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED,
};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::Controls::*;
use windows::Win32::UI::Shell::{
    FileOpenDialog, IFileOpenDialog, FOS_FORCEFILESYSTEM, FOS_PICKFOLDERS, SIGDN_FILESYSPATH,
};
use windows::Win32::UI::WindowsAndMessaging::SendMessageW;

use crate::system::wide;

const GO: i32 = 100;
const FOLDER: i32 = 101;
const CANCEL: i32 = 2;

fn config(title: &[u16], main: &[u16], text: &[u16]) -> TASKDIALOGCONFIG {
    TASKDIALOGCONFIG {
        cbSize: size_of::<TASKDIALOGCONFIG>() as u32,
        // SAFETY: the module of this program, which has the icon.
        hInstance: unsafe { GetModuleHandleW(None) }
            .map(Into::into)
            .unwrap_or_default(),
        pszWindowTitle: PCWSTR(title.as_ptr()),
        pszMainInstruction: PCWSTR(main.as_ptr()),
        pszContent: PCWSTR(text.as_ptr()),
        // The number tauri-winres gives the icon.
        Anonymous1: TASKDIALOGCONFIG_0 {
            pszMainIcon: PCWSTR(std::ptr::without_provenance(32512)),
        },
        ..Default::default()
    }
}

/// The chosen button and whether the box was ticked.
fn show(config: &TASKDIALOGCONFIG) -> io::Result<(i32, bool)> {
    let (mut button, mut ticked) = (CANCEL, false.into());
    // SAFETY: everything `config` points at is alive in the caller.
    unsafe { TaskDialogIndirect(config, Some(&mut button), None, Some(&mut ticked)) }?;
    Ok((button, ticked.as_bool()))
}

fn ask(
    main: &str,
    text: &str,
    buttons: &[(i32, &str)],
    tick: Option<&str>,
) -> io::Result<(i32, bool)> {
    let (title, main, text) = (wide("Rune"), wide(main), wide(text));
    let tick = tick.map(wide);
    let names: Vec<_> = buttons.iter().map(|b| wide(b.1)).collect();
    let buttons: Vec<_> = buttons
        .iter()
        .zip(&names)
        .map(|(b, name)| TASKDIALOG_BUTTON {
            nButtonID: b.0,
            pszButtonText: PCWSTR(name.as_ptr()),
        })
        .collect();
    let mut config = config(&title, &main, &text);
    config.dwCommonButtons = TDCBF_CANCEL_BUTTON;
    config.cButtons = buttons.len() as u32;
    config.pButtons = buttons.as_ptr();
    config.nDefaultButton = GO;
    if let Some(tick) = &tick {
        config.pszVerificationText = PCWSTR(tick.as_ptr());
        config.nDefaultButton = CANCEL;
    }
    show(&config)
}

pub enum Answer {
    Go,
    Folder,
    Cancel,
}

pub fn ask_install(version: &str, folder: &Path) -> io::Result<Answer> {
    let update = folder.join("rune.exe").exists();
    let (main, go) = if update {
        ("Update Rune?", "Update")
    } else {
        ("Install Rune?", "Install")
    };
    let text = format!("Version {version}\n{}", folder.display());
    Ok(
        match ask(
            main,
            &text,
            &[(GO, go), (FOLDER, "Change folder\u{2026}")],
            None,
        )?
        .0
        {
            GO => Answer::Go,
            FOLDER => Answer::Folder,
            _ => Answer::Cancel,
        },
    )
}

/// None when the person closes the window without choosing.
pub fn pick_folder() -> io::Result<Option<PathBuf>> {
    // SAFETY: COM is started on this thread; the returned text is freed after it is copied.
    unsafe {
        _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let window: IFileOpenDialog =
            CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)?;
        window.SetOptions(window.GetOptions()? | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM)?;
        if window.Show(None).is_err() {
            return Ok(None);
        }
        let name = window.GetResult()?.GetDisplayName(SIGDN_FILESYSPATH)?;
        let folder = PathBuf::from(std::ffi::OsString::from_wide(name.as_wide()));
        CoTaskMemFree(Some(name.0 as *const _));
        Ok(Some(folder))
    }
}

/// Whether to delete the projects too; None when Rune is to stay.
pub fn ask_remove() -> io::Result<Option<bool>> {
    let (button, projects) = ask(
        "Remove Rune?",
        "Your projects stay on this computer unless you tick the box.",
        &[(GO, "Remove")],
        Some("Delete my projects too. This cannot be undone."),
    )?;
    Ok((button == GO).then_some(projects))
}

pub fn problem(text: &str) {
    let (title, main, text) = (wide("Rune"), wide("That did not work"), wide(text));
    let mut config = config(&title, &main, &text);
    config.Anonymous1.pszMainIcon = TD_ERROR_ICON;
    config.dwCommonButtons = TDCBF_CLOSE_BUTTON;
    _ = show(&config);
}

struct Progress<'a> {
    total: u64,
    done: &'a AtomicU64,
    result: &'a Mutex<Option<io::Result<()>>>,
}

unsafe extern "system" fn on_event(
    window: HWND,
    event: TASKDIALOG_NOTIFICATIONS,
    _: WPARAM,
    _: LPARAM,
    data: isize,
) -> HRESULT {
    // SAFETY: `data` is the Progress in `working`, alive while the dialog is.
    let progress = unsafe { &*(data as *const Progress) };
    let finished = progress.result.lock().unwrap().is_some();
    let send = |message: TASKDIALOG_MESSAGES, a: usize| {
        // SAFETY: messages with plain numbers to the dialog that called.
        unsafe { SendMessageW(window, message.0 as u32, Some(WPARAM(a)), Some(LPARAM(0))) };
    };
    match event {
        // Halfway through, there is nothing sensible to cancel to.
        TDN_CREATED => send(TDM_ENABLE_BUTTON, CANCEL as usize),
        TDN_TIMER => {
            let part = progress.done.load(Ordering::Relaxed) * 100 / progress.total.max(1);
            send(TDM_SET_PROGRESS_BAR_POS, part as usize);
            if finished {
                send(TDM_ENABLE_BUTTON, CANCEL as usize);
                // SAFETY: as above; 1 enables the button that ends the dialog.
                unsafe {
                    let enable = TDM_ENABLE_BUTTON.0 as u32;
                    SendMessageW(
                        window,
                        enable,
                        Some(WPARAM(CANCEL as usize)),
                        Some(LPARAM(1)),
                    );
                }
                send(TDM_CLICK_BUTTON, CANCEL as usize);
            }
        }
        TDN_BUTTON_CLICKED if !finished => return S_FALSE,
        _ => {}
    }
    S_OK
}

/// Does the work beside a window that shows how far it is, and closes by itself.
pub fn working(
    total: u64,
    done: &AtomicU64,
    work: impl FnOnce() -> io::Result<()> + Send,
) -> io::Result<()> {
    let result = Mutex::new(None);
    let progress = Progress {
        total,
        done,
        result: &result,
    };
    std::thread::scope(|scope| {
        let worker = scope.spawn(|| {
            let r = work();
            *result.lock().unwrap() = Some(r);
        });
        let (title, main, text) = (
            wide("Rune"),
            wide("Installing Rune"),
            wide("Rune opens when it is ready."),
        );
        let mut config = config(&title, &main, &text);
        config.dwFlags = TDF_SHOW_PROGRESS_BAR | TDF_CALLBACK_TIMER;
        config.dwCommonButtons = TDCBF_CANCEL_BUTTON;
        config.pfCallback = Some(on_event);
        config.lpCallbackData = &progress as *const _ as isize;
        // The work goes on without the window, should Windows not show it.
        _ = show(&config);
        _ = worker.join();
    });
    result.into_inner().unwrap().unwrap_or(Ok(()))
}
