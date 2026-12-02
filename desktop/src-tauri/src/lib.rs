use std::net::{TcpStream, ToSocketAddrs};
use std::sync::Mutex;
use std::time::Duration;

use tauri::{Manager, RunEvent};
use tauri_plugin_shell::process::CommandChild;
use tauri_plugin_shell::ShellExt;

const BACKEND_HOST: &str = "127.0.0.1:8765";

/// Holds the sidecar we started so it can be stopped when the app exits.
/// `None` when a service was already listening (development runs, or a reused
/// instance), in which case shutting it down is none of our business.
struct Sidecar(Mutex<Option<CommandChild>>);

/// Stops the sidecar and everything it spawned. A PyInstaller one-file build
/// re-executes itself, so killing only the bootloader would leave the real
/// server holding port 8765.
#[cfg(windows)]
fn stop_process_tree(pid: u32) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let _ = std::process::Command::new("taskkill")
        .args(["/PID", &pid.to_string(), "/T", "/F"])
        .creation_flags(CREATE_NO_WINDOW)
        .status();
}

#[cfg(not(windows))]
fn stop_process_tree(_pid: u32) {}

/// Returns true when the local finance service already answers on its port.
fn backend_is_running() -> bool {
    let Ok(mut addrs) = BACKEND_HOST.to_socket_addrs() else {
        return false;
    };
    match addrs.next() {
        Some(addr) => TcpStream::connect_timeout(&addr, Duration::from_millis(400)).is_ok(),
        None => false,
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(Sidecar(Mutex::new(None)))
        .setup(|app| {
            // In a packaged build the FastAPI service ships as a sidecar binary.
            // It binds to loopback only; the webview talks to 127.0.0.1:8765.
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                if backend_is_running() {
                    return;
                }
                match handle.shell().sidecar("gpay-analyser-backend") {
                    Ok(command) => match command.args(["--port", "8765"]).spawn() {
                        Ok((_events, child)) => {
                            let state = handle.state::<Sidecar>();
                            let _ = state.0.lock().map(|mut slot| *slot = Some(child));
                        }
                        Err(error) => {
                            eprintln!("could not start the local finance service: {error}");
                        }
                    },
                    Err(error) => {
                        // Development runs start uvicorn manually, so this is expected there.
                        eprintln!("finance service sidecar not bundled: {error}");
                    }
                }
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building GPay Analyser");

    app.run(|handle, event| {
        // Otherwise the Python service outlives the window, keeps port 8765
        // busy and gets silently reused (with its old code) on the next launch.
        if let RunEvent::Exit = event {
            let state = handle.state::<Sidecar>();
            let child = state.0.lock().ok().and_then(|mut slot| slot.take());
            if let Some(child) = child {
                stop_process_tree(child.pid());
                let _ = child.kill();
            }
        }
    });
}
