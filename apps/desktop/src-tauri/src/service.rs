//! Rune's own service on this computer: the bundled Python runs `app.local` (see backend/app/local.py).
//! It starts when the web layer first asks for it and ends when this process does, because it watches
//! the pipe that is held open here.

pub mod backup;

use std::{
    fs::{self, File},
    io::{BufRead, BufReader},
    net::TcpListener,
    path::{Path, PathBuf},
    process::{Child, ChildStdin, Command, Stdio},
    sync::Mutex,
};

use serde::{Deserialize, Serialize};
use tauri::{
    plugin::{Builder, TauriPlugin},
    Manager, Runtime, State,
};

/// The owner's sign-in, as the service prints it once it is ready.
#[derive(Clone, Serialize, Deserialize)]
pub struct Owner {
    email: String,
    password: String,
}

pub struct Service {
    program: PathBuf,
    data: PathBuf,
    port: u16,
    running: Mutex<Option<(Child, Owner)>>,
    /// A backup or a restore under way. It stops when this is let go.
    copying: Mutex<Option<ChildStdin>>,
}

fn is_free(port: u16) -> bool {
    TcpListener::bind(("127.0.0.1", port)).is_ok()
}

/// The port of last time if it is still free, else any free one.
fn choose_port(data: &Path) -> std::io::Result<u16> {
    let kept = fs::read_to_string(data.join("port"))
        .ok()
        .and_then(|text| text.trim().parse::<u16>().ok())
        .filter(|port| *port >= 1024 && is_free(*port));
    match kept {
        Some(port) => Ok(port),
        None => Ok(TcpListener::bind(("127.0.0.1", 0))?.local_addr()?.port()),
    }
}

impl Service {
    /// The bundled Python with one of the modules of the service. It ends when its input is closed.
    fn python(&self, module: &str, log: File) -> Command {
        let mut command = Command::new(self.program.join("python").join("python.exe"));
        command
            .args(["-X", "utf8", "-m", module])
            .current_dir(&self.program)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(log);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            command.creation_flags(CREATE_NO_WINDOW);
        }
        command
    }

    fn start(&self) -> Result<Owner, String> {
        let mut running = self.running.lock().map_err(|e| e.to_string())?;
        if let Some((child, owner)) = running.as_mut() {
            if matches!(child.try_wait(), Ok(None)) {
                return Ok(owner.clone());
            }
        }
        *running = None;
        let failed = |e: std::io::Error| format!("The service could not start: {e}");
        // One that Rune could not put in its place when it was restored.
        backup::place_restored(&self.data).map_err(failed)?;
        fs::create_dir_all(&self.data).map_err(failed)?;
        fs::write(self.data.join("port"), self.port.to_string()).map_err(failed)?;
        // Replaced at every start, so it cannot grow without end.
        let log = File::create(self.data.join("service.log")).map_err(failed)?;

        let mut child = self
            .python("app.local", log)
            .arg(&self.data)
            .arg(self.port.to_string())
            .spawn()
            .map_err(failed)?;
        let mut line = String::new();
        if let Some(out) = child.stdout.take() {
            BufReader::new(out).read_line(&mut line).map_err(failed)?;
        }
        let Ok(owner) = serde_json::from_str::<Owner>(&line) else {
            let _ = child.kill();
            let _ = child.wait();
            return Err(format!(
                "The service could not start. Details are in {}",
                self.data.join("service.log").display()
            ));
        };
        *running = Some((child, owner.clone()));
        Ok(owner)
    }
}

#[tauri::command(async)]
pub fn service_start(service: State<'_, Service>) -> Result<Owner, String> {
    service.start()
}

impl Service {
    /// Nothing when no port was free.
    pub fn port(&self) -> Option<u16> {
        (self.port > 0).then_some(self.port)
    }
}

/// Whether there is a workspace on this computer: its database was made at some time.
fn is_kept(data: &Path) -> bool {
    data.join("pgdata").join("PG_VERSION").is_file()
}

#[tauri::command(async)]
pub fn service_kept(service: State<'_, Service>) -> bool {
    is_kept(&service.data)
}

/// Opens the folder that holds the one of the workspace, with that one picked. The page never learns
/// or chooses the path.
#[tauri::command(async)]
pub fn service_show(service: State<'_, Service>) -> Result<(), String> {
    if !is_kept(&service.data) {
        return Err("There is no workspace on this computer.".into());
    }
    tauri_plugin_opener::reveal_item_in_dir(&service.data).map_err(|e| e.to_string())
}

/// Tells the page the port before it loads: the address of the service is then known without waiting.
pub fn plugin<R: Runtime>() -> TauriPlugin<R> {
    let data = dirs_data();
    let port = choose_port(&data).unwrap_or(0);
    Builder::new("service")
        .js_init_script(format!("window.__RUNE_LOCAL_PORT__={port};"))
        .setup(move |app, _| {
            app.manage(Service {
                program: app.path().resource_dir()?.join("service"),
                data: app.path().app_local_data_dir()?.join("service"),
                port,
                running: Mutex::new(None),
                copying: Mutex::new(None),
            });
            Ok(())
        })
        .build()
}

/// The same folder Tauri names later; it is needed before the app exists.
fn dirs_data() -> PathBuf {
    PathBuf::from(std::env::var_os("LOCALAPPDATA").unwrap_or_default())
        .join(crate::ID)
        .join("service")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_its_port_unless_it_is_taken() {
        let data = tempfile::tempdir().unwrap();
        let first = choose_port(data.path()).unwrap();
        fs::write(data.path().join("port"), first.to_string()).unwrap();
        assert_eq!(choose_port(data.path()).unwrap(), first);
        let _taken = TcpListener::bind(("127.0.0.1", first)).unwrap();
        assert_ne!(choose_port(data.path()).unwrap(), first);
        for bad in ["", "80", "99999", "x"] {
            fs::write(data.path().join("port"), bad).unwrap();
            assert!(choose_port(data.path()).unwrap() >= 1024);
        }
    }

    #[test]
    fn a_workspace_is_there_once_its_database_was_made() {
        let data = tempfile::tempdir().unwrap();
        // Looked at before it was ever opened: only the port is in the folder.
        fs::write(data.path().join("port"), "5000").unwrap();
        assert!(!is_kept(data.path()));
        fs::create_dir(data.path().join("pgdata")).unwrap();
        fs::write(data.path().join("pgdata/PG_VERSION"), "16").unwrap();
        assert!(is_kept(data.path()));
    }

    #[test]
    fn says_so_when_the_program_is_missing_and_can_be_asked_again() {
        let data = tempfile::tempdir().unwrap();
        let service = Service {
            program: data.path().join("nothing"),
            data: data.path().join("data"),
            port: 0,
            running: Mutex::new(None),
            copying: Mutex::new(None),
        };
        for _ in 0..2 {
            assert!(service.start().err().unwrap().contains("could not start"));
        }
    }
}
