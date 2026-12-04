use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, MutexGuard, PoisonError};

use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, Wry};

use crate::closing;
use crate::data::FileError;

const TRAY_ID: &str = "main";
const OPEN: &str = "open";
const QUIT: &str = "quit";

type TrayItems = (MenuItem<Wry>, MenuItem<Wry>);

#[derive(Default)]
pub struct Tray {
    ready: AtomicBool,
    items: Mutex<Option<TrayItems>>,
}

impl Tray {
    pub fn is_ready(&self) -> bool {
        self.ready.load(Ordering::SeqCst)
    }

    fn set_ready(&self, items: TrayItems) {
        *held(&self.items) = Some(items);
        self.ready.store(true, Ordering::SeqCst);
    }
}

#[derive(Default)]
pub struct AppMenu(Mutex<Option<MenuItem<Wry>>>);

impl AppMenu {
    #[cfg(target_os = "macos")]
    pub fn keep_quit(&self, item: MenuItem<Wry>) {
        *held(&self.0) = Some(item);
    }
}

pub(crate) fn held<T>(lock: &Mutex<T>) -> MutexGuard<'_, T> {
    lock.lock().unwrap_or_else(PoisonError::into_inner)
}

fn texted(item: &MenuItem<Wry>, text: &str) -> Result<(), FileError> {
    item.set_text(text)
        .map_err(|error| FileError::other(error.to_string()))
}

#[tauri::command]
pub fn menu_texts(app: AppHandle, open: String, quit: String) -> Result<(), FileError> {
    if let Some((open_item, quit_item)) = held(&app.state::<Tray>().items).as_ref() {
        texted(open_item, &open)?;
        texted(quit_item, &quit)?;
    }
    if let Some(quit_item) = held(&app.state::<AppMenu>().0).as_ref() {
        texted(quit_item, &quit)?;
    }
    Ok(())
}

#[cfg(target_os = "linux")]
fn tray_library_found() -> bool {
    ["libayatana-appindicator3.so.1", "libappindicator3.so.1"]
        .iter()
        .any(|name| unsafe { libloading::Library::new(*name) }.is_ok())
}

#[cfg(not(target_os = "linux"))]
fn tray_library_found() -> bool {
    true
}

pub fn build_tray(app: &AppHandle) {
    if !tray_library_found() {
        println!("tray not available: no appindicator library");
        return;
    }
    match try_tray(app) {
        Ok(items) => app.state::<Tray>().set_ready(items),
        Err(error) => println!("tray not available: {error}"),
    }
}

fn try_tray(app: &AppHandle) -> tauri::Result<TrayItems> {
    let open = MenuItem::with_id(app, OPEN, "Open doji", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, QUIT, "Quit doji", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &quit])?;
    let mut tray = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("doji")
        .menu(&menu)
        .show_menu_on_left_click(!cfg!(target_os = "windows"))
        .on_menu_event(|app, event| match event.id().as_ref() {
            OPEN => show(app),
            QUIT => closing::begin(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if !cfg!(target_os = "windows") {
                return;
            }
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok((open, quit))
}

pub fn hide(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.hide();
    }
    let _ = app.emit_to("main", "doji:hidden", ());
    #[cfg(target_os = "macos")]
    let _ = app.set_activation_policy(tauri::ActivationPolicy::Accessory);
    println!("doji hidden: still watching alerts");
}

pub fn show(app: &AppHandle) {
    if crate::closing::leaving(app) {
        return;
    }
    #[cfg(target_os = "macos")]
    let _ = app.set_activation_policy(tauri::ActivationPolicy::Regular);
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
    println!("doji shown");
}
