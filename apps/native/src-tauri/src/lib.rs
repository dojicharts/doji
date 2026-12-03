mod closing;
mod data;
mod links;

use tauri::webview::NewWindowResponse;
use tauri::{Manager, WebviewWindowBuilder, WindowEvent};

const TEST_HOOKS: &str = "DOJI_TEST_HOOKS";

fn test_hooks_on() -> bool {
    std::env::var(TEST_HOOKS).as_deref() == Ok("1")
}

#[cfg(target_os = "macos")]
fn set_menu(app: &tauri::App) -> tauri::Result<()> {
    use tauri::menu::{Menu, MenuItem};

    let menu = Menu::default(app.handle())?;
    // Cmd+Q from the predefined item ends the process without asking the app, so it cannot wait for the save.
    if let Some(tauri::menu::MenuItemKind::Submenu(about)) = menu.items()?.into_iter().next() {
        if let Some(quit) = about.items()?.pop() {
            about.remove(&quit)?;
        }
        about.append(&MenuItem::with_id(
            app,
            "quit",
            "Quit doji",
            true,
            Some("CmdOrCtrl+Q"),
        )?)?;
    }
    app.set_menu(menu)?;
    app.on_menu_event(|app, event| {
        if event.id() == "quit" {
            closing::begin(app);
        }
    });
    Ok(())
}

fn read_close_orders(app: &tauri::AppHandle) {
    let handle = app.clone();
    std::thread::spawn(move || {
        for line in std::io::stdin().lines().map_while(Result::ok) {
            if line.trim() == "close"
                && let Some(window) = handle.get_webview_window("main")
            {
                let _ = window.close();
            }
        }
    });
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_websocket::init())
        .manage(data::DataFolder::default())
        .manage(closing::Closing::default())
        .invoke_handler(tauri::generate_handler![
            data::launch,
            data::use_data_folder,
            data::files_read,
            data::files_write,
            data::files_copy,
            data::files_remove,
            data::files_list,
            data::files_changed_at,
            data::secret_load,
            data::secret_save,
            data::secret_clear,
            closing::page_ready,
            closing::close_now,
        ])
        .setup(|app| {
            let config = app.config().app.windows[0].clone();
            WebviewWindowBuilder::from_config(app.handle(), &config)?
                .on_navigation(links::allow)
                .on_new_window(|url, _| {
                    links::open_outside(&url);
                    NewWindowResponse::Deny
                })
                .on_document_title_changed(|window, title| {
                    let _ = window.set_title(&title);
                })
                .visible(!test_hooks_on())
                .build()?;
            #[cfg(target_os = "macos")]
            set_menu(app)?;
            if test_hooks_on() {
                read_close_orders(app.handle());
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                closing::begin(window.app_handle());
            }
        })
        .run(tauri::generate_context!())
        .expect("doji could not start");
}
