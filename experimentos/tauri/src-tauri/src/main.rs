use std::fs::{OpenOptions, create_dir_all};
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use tauri::menu::{Menu, MenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Manager, WindowEvent};

static LOG_FILE: Mutex<Option<std::path::PathBuf>> = Mutex::new(None);

fn epoch_ms() -> u128 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0)
}

// Hora local con zona, sin dependencias: `date` ya sabe la zona del sistema.
fn stamp() -> String {
    let ms = epoch_ms();
    let out = std::process::Command::new("date")
        .arg("+%Y-%m-%dT%H:%M:%S%z")
        .output()
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .unwrap_or_default();
    format!("{out}.{:03}", ms % 1000)
}

fn write_log(line: &str) {
    let text = format!("{} {}", stamp(), line);
    println!("{text}");
    if let Some(path) = LOG_FILE.lock().ok().and_then(|g| g.clone()) {
        if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(path) {
            let _ = writeln!(file, "{text}");
        }
    }
}

// Solo para automatizar la prueba sin tocar la interfaz: SPIKE_WS_MODE (plugin|webview), SPIKE_AUTO_OAUTH (segundos hasta pulsar el botón) y SPIKE_CLOSE_AFTER_S y SPIKE_SHOW_AFTER_S (segundos hasta cerrar y hasta mostrar la ventana, como el botón rojo y «Mostrar»).
#[tauri::command]
fn spike_env(name: String) -> Option<String> {
    matches!(name.as_str(), "SPIKE_WS_MODE" | "SPIKE_AUTO_OAUTH").then(|| std::env::var(&name).ok()).flatten()
}

#[tauri::command]
fn spike_log(line: String) {
    write_log(&line);
}

fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
        write_log("window:shown");
    }
}

fn query_param(query: &str, key: &str) -> Option<String> {
    query.split('&').find_map(|pair| {
        let (k, v) = pair.split_once('=')?;
        (k == key).then(|| v.to_string())
    })
}

fn page(body: &str) -> String {
    let html = format!(
        "<!doctype html><meta charset=utf-8><title>doji spike</title><body style=\"font:16px system-ui;margin:3em\">{body}</body>"
    );
    format!(
        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
        html.len(),
        html
    )
}

fn not_found() -> String {
    "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".to_string()
}

fn serve(mut stream: TcpStream, app: &AppHandle, port: u16) -> bool {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let mut buffer = [0u8; 4096];
    let read = stream.read(&mut buffer).unwrap_or(0);
    let request = String::from_utf8_lossy(&buffer[..read]).to_string();
    let first = request.lines().next().unwrap_or("");
    let mut parts = first.split_whitespace();
    let (method, target) = (parts.next().unwrap_or(""), parts.next().unwrap_or(""));
    let (path, query) = target.split_once('?').unwrap_or((target, ""));
    write_log(&format!("oauth:request {method} {path} (puerto {port})"));
    let mut done = false;
    let answer = match (method, path) {
        ("GET", "/fake-google") => {
            let state = query_param(query, "state").unwrap_or_default();
            page(&format!(
                "<h1>Google (falso)</h1><p>doji spike quiere guardar archivos en tu Drive.</p><p><a href=\"/oauth/google?code=fake-code&state={state}\">Permitir</a></p>"
            ))
        }
        ("GET", "/oauth/google") => {
            let code = query_param(query, "code").unwrap_or_default();
            let state = query_param(query, "state").unwrap_or_default();
            let _ = app.emit("fake-oauth", serde_json::json!({ "code": code, "state": state, "port": port }));
            show_main(app);
            done = true;
            page("<h1>Listo</h1><p>Vuelve a doji spike.</p>")
        }
        _ => not_found(),
    };
    let _ = stream.write_all(answer.as_bytes());
    done
}

#[tauri::command]
fn start_fake_sign_in(app: AppHandle, state: String) -> Result<u16, String> {
    let _ = state;
    let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    write_log(&format!("oauth:listener port={port}"));
    thread::spawn(move || {
        let deadline = Instant::now() + Duration::from_secs(300);
        while Instant::now() < deadline {
            match listener.accept() {
                Ok((stream, _)) => {
                    let _ = stream.set_nonblocking(false);
                    if serve(stream, &app, port) {
                        write_log(&format!("oauth:listener closed port={port} (callback received)"));
                        return;
                    }
                }
                Err(_) => thread::sleep(Duration::from_millis(50)),
            }
        }
        write_log(&format!("oauth:listener closed port={port} (5 min timeout)"));
    });
    Ok(port)
}

fn main() {
    write_log(&format!("rust:start {}", epoch_ms()));
    tauri::Builder::default()
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_websocket::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![spike_log, spike_env, start_fake_sign_in])
        .setup(|app| {
            if let Ok(dir) = app.path().app_log_dir() {
                let _ = create_dir_all(&dir);
                *LOG_FILE.lock().unwrap() = Some(dir.join("spike.log"));
                write_log(&format!("log:file {}", dir.join("spike.log").display()));
            }

            if let Some(window) = app.get_webview_window("main") {
                let scale = window.scale_factor().unwrap_or(1.0);
                let pos = window.outer_position().map(|p| (p.x, p.y)).unwrap_or((0, 0));
                let size = window.outer_size().map(|s| (s.width, s.height)).unwrap_or((0, 0));
                write_log(&format!(
                    "window:geometry outer_position={},{} outer_size={}x{} scale_factor={scale}",
                    pos.0, pos.1, size.0, size.1
                ));
            }

            let show = MenuItem::with_id(app, "show", "Mostrar", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Salir", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &quit])?;
            let mut tray = TrayIconBuilder::new().menu(&menu).on_menu_event(|app, event| match event.id.as_ref() {
                "show" => show_main(app),
                "quit" => app.exit(0),
                _ => {}
            });
            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            tray.build(app)?;

            if let Some(seconds) = std::env::var("SPIKE_CLOSE_AFTER_S").ok().and_then(|v| v.parse::<u64>().ok()) {
                let handle = app.handle().clone();
                thread::spawn(move || {
                    thread::sleep(Duration::from_secs(seconds));
                    write_log("window:close requested by SPIKE_CLOSE_AFTER_S (same path as the red button)");
                    if let Some(window) = handle.get_webview_window("main") {
                        let _ = window.close();
                    }
                });
            }

            if let Some(seconds) = std::env::var("SPIKE_SHOW_AFTER_S").ok().and_then(|v| v.parse::<u64>().ok()) {
                let handle = app.handle().clone();
                thread::spawn(move || {
                    thread::sleep(Duration::from_secs(seconds));
                    show_main(&handle);
                });
            }

            thread::spawn(|| {
                let mut laps: u64 = 0;
                let mut last = Instant::now();
                let mut max_gap: u128 = 0;
                loop {
                    thread::sleep(Duration::from_secs(1));
                    laps += 1;
                    let gap = last.elapsed().as_millis();
                    last = Instant::now();
                    max_gap = max_gap.max(gap);
                    if laps % 60 == 0 {
                        write_log(&format!("rust-timer: n={laps} max_gap_ms={max_gap}"));
                        max_gap = 0;
                    }
                }
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
                write_log("window:hidden");
            }
        })
        .run(tauri::generate_context!())
        .expect("error al arrancar doji spike");
}
