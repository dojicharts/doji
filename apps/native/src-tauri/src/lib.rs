mod alerts;
mod bridge;
mod closing;
mod data;
mod google;
mod links;
mod login;
mod mcp;
mod orders;
mod saving;
mod updates;
mod window;

use std::ffi::OsString;

use tauri::ipc::CapabilityBuilder;
use tauri::webview::NewWindowResponse;
use tauri::{Manager, WebviewWindowBuilder, WindowEvent};

const TEST_HOOKS: &str = "DOJI_TEST_HOOKS";

// `doji --mcp` is the program an AI app runs: it opens no window and starts nothing of the app.
pub const MCP_FLAG: &str = bridge::FLAG;

pub fn bridge_main() -> i32 {
    bridge::run()
}

pub(crate) fn test_hooks_on() -> bool {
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
        let quit = MenuItem::with_id(app, "quit", "Quit doji", true, Some("CmdOrCtrl+Q"))?;
        about.append(&quit)?;
        app.state::<window::AppMenu>().keep_quit(quit);
    }
    app.set_menu(menu)?;
    app.on_menu_event(|app, event| {
        if event.id() == "quit" {
            closing::begin(app);
        }
    });
    Ok(())
}

// Opening the app again shows its window, unless it was the bridge of an AI app starting it hidden.
fn shows_when_opened_again(args: &[String]) -> bool {
    !login::started_hidden(args.iter().cloned())
}

fn starts_hidden() -> bool {
    test_hooks_on() || login::started_hidden(std::env::args())
}

fn without_hidden(args: Vec<OsString>) -> Vec<OsString> {
    args.into_iter()
        .filter(|arg| *arg != *login::HIDDEN_FLAG)
        .collect()
}

// A restart repeats the arguments of this process, and one started at login was told to stay hidden: whoever asks
// for the restart is using the window. Tauri manages an Env of its own later, and only the first one is kept.
fn env_for_restart() -> tauri::Env {
    let mut env = tauri::Env::default();
    env.args_os = without_hidden(env.args_os);
    env
}

fn on_run(app: &tauri::AppHandle, event: tauri::RunEvent) {
    #[cfg(target_os = "macos")]
    if let tauri::RunEvent::Reopen { .. } = event {
        window::show(app);
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (app, event);
}

pub fn run() {
    let mut builder = tauri::Builder::default();
    if std::env::var_os("DOJI_DATA_DIR").is_none() {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, _folder| {
            if shows_when_opened_again(&args) {
                window::show(app);
                println!("doji shown: opened again");
            }
        }));
    }
    let mut context = tauri::generate_context!();
    updates::use_test_server(context.config_mut(), |name| std::env::var(name).ok());
    let app = builder
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_websocket::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec![login::HIDDEN_FLAG]),
        ))
        .manage(env_for_restart())
        .manage(data::DataFolder::default())
        .manage(closing::Closing::default())
        .manage(window::Tray::default())
        .manage(window::AppMenu::default())
        .manage(google::GoogleReturn::default())
        .manage(updates::Updates::default())
        .manage(saving::Saving::default())
        .manage(mcp::AiDoor::default())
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
            alerts::alerts_plan,
            alerts::alerts_closes,
            alerts::alerts_pending,
            alerts::alerts_recorded,
            login::start_at_login,
            login::set_start_at_login,
            window::menu_texts,
            google::google_return_open,
            google::google_return_close,
            google::google_return_answer,
            saving::save_file,
            updates::update_waiting,
            updates::update_texts,
            updates::update_restart,
            mcp::mcp_open,
            mcp::mcp_take,
            mcp::mcp_answer,
            mcp::mcp_command,
        ])
        .setup(|app| {
            let hidden = starts_hidden();
            if let Some(api) = data::test_google_api(|name| std::env::var(name).ok()) {
                app.add_capability(
                    CapabilityBuilder::new("test-google")
                        .window("main")
                        .permission_scoped(
                            "http:default",
                            vec![serde_json::json!({ "url": format!("{api}/*") })],
                            Vec::<serde_json::Value>::new(),
                        ),
                )?;
            }
            app.manage(alerts::Alerts::new(
                app.handle().clone(),
                alerts::Config::from_vars(|name| std::env::var(name).ok()),
            ));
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
                .visible(!hidden)
                .build()?;
            #[cfg(target_os = "macos")]
            set_menu(app)?;
            window::build_tray(app.handle());
            updates::start(
                app.handle(),
                updates::plan_from(|name| std::env::var(name).ok(), cfg!(debug_assertions)),
            );
            if hidden {
                #[cfg(target_os = "macos")]
                let _ = app
                    .handle()
                    .set_activation_policy(tauri::ActivationPolicy::Accessory);
                println!("doji started hidden");
            }
            if test_hooks_on() {
                orders::read_orders(app.handle());
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let app = window.app_handle();
                if app.state::<window::Tray>().is_ready() {
                    window::hide(app);
                } else {
                    closing::begin(app);
                }
            }
        })
        .build(context)
        .expect("doji could not start");
    app.run(on_run);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(list: &[&str]) -> Vec<String> {
        list.iter().map(|item| item.to_string()).collect()
    }

    #[test]
    fn should_restart_with_every_argument_but_the_one_that_hides_the_window() {
        let given = ["/Applications/doji", "--hidden", "--other", "--hidden-not"]
            .map(OsString::from)
            .to_vec();
        assert_eq!(
            without_hidden(given),
            ["/Applications/doji", "--other", "--hidden-not"]
                .map(OsString::from)
                .to_vec()
        );
    }

    #[test]
    fn should_show_the_window_when_the_app_is_opened_again_but_not_when_it_is_started_hidden() {
        assert!(shows_when_opened_again(&args(&["doji"])));
        assert!(!shows_when_opened_again(&args(&["doji", "--hidden"])));
    }
}
