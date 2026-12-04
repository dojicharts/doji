use std::sync::Mutex;
use std::time::Duration;

use tauri::utils::config::BundleType;
use tauri::{AppHandle, Manager};
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::window::held;

const FIRST_CHECK: Duration = Duration::from_secs(60);
const EVERY: Duration = Duration::from_secs(6 * 60 * 60);
const TEST_URL: &str = "DOJI_UPDATES_URL";

#[derive(Debug, PartialEq)]
pub enum Plan {
    Off(&'static str),
    On { first: Duration, every: Duration },
}

fn test_endpoint(var: &impl Fn(&str) -> Option<String>) -> Option<String> {
    if var("DOJI_TEST_HOOKS").as_deref() != Some("1") {
        return None;
    }
    var(TEST_URL).filter(|url| !url.is_empty())
}

pub fn plan_from(var: impl Fn(&str) -> Option<String>, debug: bool) -> Plan {
    if debug {
        return Plan::Off("debug build");
    }
    if test_endpoint(&var).is_some() {
        return Plan::On {
            first: Duration::ZERO,
            every: EVERY,
        };
    }
    if var("DOJI_TEST_HOOKS").as_deref() == Some("1") {
        return Plan::Off("test hooks");
    }
    if var("DOJI_OFFLINE").is_some_and(|value| !value.is_empty()) {
        return Plan::Off("offline");
    }
    Plan::On {
        first: FIRST_CHECK,
        every: EVERY,
    }
}

fn point_at(updater: &mut serde_json::Value, url: &str) {
    updater["endpoints"] = serde_json::json!([url]);
    updater["dangerousInsecureTransportProtocol"] = serde_json::json!(true);
}

pub fn use_test_server(config: &mut tauri::Config, var: impl Fn(&str) -> Option<String>) {
    if let Some(url) = test_endpoint(&var)
        && let Some(updater) = config.plugins.0.get_mut("updater")
    {
        point_at(updater, &url);
    }
}

#[derive(Debug, PartialEq)]
enum When {
    Now,
    OnQuit,
    Never,
}

fn when_to_install(bundle: Option<BundleType>) -> When {
    match bundle {
        Some(BundleType::App | BundleType::AppImage) => When::Now,
        Some(BundleType::Nsis | BundleType::Msi | BundleType::Deb | BundleType::Rpm) => {
            When::OnQuit
        }
        _ => When::Never,
    }
}

#[derive(Default)]
pub struct Updates {
    ready: Mutex<Option<(Update, Vec<u8>)>>,
    handled: Mutex<Option<String>>,
}

impl Updates {
    fn handled(&self, version: &str) -> bool {
        held(&self.handled).as_deref() == Some(version)
    }

    fn mark_handled(&self, version: &str) {
        *held(&self.handled) = Some(version.to_string());
    }

    fn keep_ready(&self, update: Update, bytes: Vec<u8>) {
        *held(&self.ready) = Some((update, bytes));
    }

    pub fn has_ready(&self) -> bool {
        held(&self.ready).is_some()
    }

    fn take_ready(&self) -> Option<(Update, Vec<u8>)> {
        held(&self.ready).take()
    }
}

pub fn start(app: &AppHandle, plan: Plan) {
    match plan {
        Plan::Off(why) => println!("updates: off ({why})"),
        Plan::On { first, every } => {
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(first).await;
                loop {
                    check(&app).await;
                    tokio::time::sleep(every).await;
                }
            });
        }
    }
}

async fn check(app: &AppHandle) {
    let current = app.package_info().version.to_string();
    let found = match app.updater() {
        Ok(updater) => updater.check().await,
        Err(error) => Err(error),
    };
    let update = match found {
        Err(error) => {
            println!("updates: check failed: {error}");
            return;
        }
        Ok(None) => {
            println!("updates: up to date ({current})");
            return;
        }
        Ok(Some(update)) => update,
    };
    let version = update.version.clone();
    let updates = app.state::<Updates>();
    if updates.handled(&version) {
        return;
    }
    println!("updates: {version} found (running {current})");
    let bytes = match update.download(|_, _| {}, || {}).await {
        Ok(bytes) => bytes,
        Err(error) => {
            println!("updates: {version} rejected: {error}");
            return;
        }
    };
    match when_to_install(tauri::utils::platform::bundle_type()) {
        When::Now => match update.install(&bytes) {
            Ok(()) => {
                updates.mark_handled(&version);
                println!("updates: {version} installed, opens next time");
            }
            Err(error) => {
                updates.mark_handled(&version);
                println!("updates: {version} not installed: {error}");
            }
        },
        When::OnQuit => {
            updates.keep_ready(update, bytes);
            updates.mark_handled(&version);
            println!("updates: {version} ready, installs on quit");
            tell(app, &version);
        }
        When::Never => println!(
            "updates: {version} verified, not installed: this copy was not installed by an installer"
        ),
    }
}

fn tell(app: &AppHandle, version: &str) {
    let mut body = "It installs when you quit doji from its icon.".to_string();
    if cfg!(target_os = "linux") {
        body.push_str(" Your system will ask for your password.");
    }
    let shown = app
        .notification()
        .builder()
        .title(format!("doji {version} is ready"))
        .body(body)
        .show();
    if let Err(error) = shown {
        println!("updates: notification failed: {error}");
    }
}

pub fn install_on_quit(app: &AppHandle) {
    let Some((update, bytes)) = app.state::<Updates>().take_ready() else {
        return;
    };
    let version = update.version.clone();
    println!("updates: installing {version} before quitting");
    match update.restart_after_install(false).install(&bytes) {
        Ok(()) => println!("updates: {version} installed"),
        Err(error) => println!("updates: {version} not installed: {error}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn vars(pairs: &[(&str, &str)]) -> impl Fn(&str) -> Option<String> {
        let pairs: Vec<(String, String)> = pairs
            .iter()
            .map(|(name, value)| (name.to_string(), value.to_string()))
            .collect();
        move |name| {
            pairs
                .iter()
                .find(|(key, _)| key == name)
                .map(|(_, value)| value.clone())
        }
    }

    fn normal() -> Plan {
        Plan::On {
            first: FIRST_CHECK,
            every: EVERY,
        }
    }

    #[test]
    fn should_check_a_minute_after_start_and_then_every_six_hours() {
        assert_eq!(plan_from(vars(&[]), false), normal());
        assert_eq!(FIRST_CHECK, Duration::from_secs(60));
        assert_eq!(EVERY, Duration::from_secs(21_600));
    }

    #[test]
    fn should_not_check_in_a_debug_build() {
        assert_eq!(plan_from(vars(&[]), true), Plan::Off("debug build"));
        assert_eq!(
            plan_from(
                vars(&[
                    ("DOJI_TEST_HOOKS", "1"),
                    ("DOJI_UPDATES_URL", "http://127.0.0.1:1/x")
                ]),
                true
            ),
            Plan::Off("debug build")
        );
    }

    #[test]
    fn should_not_check_when_offline() {
        assert_eq!(
            plan_from(vars(&[("DOJI_OFFLINE", "1")]), false),
            Plan::Off("offline")
        );
        assert_eq!(plan_from(vars(&[("DOJI_OFFLINE", "")]), false), normal());
    }

    #[test]
    fn should_not_check_with_test_hooks_unless_a_test_server_is_given() {
        assert_eq!(
            plan_from(vars(&[("DOJI_TEST_HOOKS", "1")]), false),
            Plan::Off("test hooks")
        );
        assert_eq!(
            plan_from(
                vars(&[("DOJI_TEST_HOOKS", "1"), ("DOJI_UPDATES_URL", "")]),
                false
            ),
            Plan::Off("test hooks")
        );
    }

    #[test]
    fn should_check_the_test_server_at_once_even_when_offline() {
        assert_eq!(
            plan_from(
                vars(&[
                    ("DOJI_TEST_HOOKS", "1"),
                    ("DOJI_OFFLINE", "1"),
                    ("DOJI_UPDATES_URL", "http://127.0.0.1:5000/latest.json"),
                ]),
                false
            ),
            Plan::On {
                first: Duration::ZERO,
                every: EVERY
            }
        );
    }

    #[test]
    fn should_ignore_the_test_server_without_test_hooks() {
        let var = vars(&[("DOJI_UPDATES_URL", "http://127.0.0.1:5000/latest.json")]);
        assert_eq!(test_endpoint(&var), None);
        assert_eq!(plan_from(&var, false), normal());
        let off = vars(&[
            ("DOJI_TEST_HOOKS", "0"),
            ("DOJI_UPDATES_URL", "http://127.0.0.1:5000/latest.json"),
        ]);
        assert_eq!(test_endpoint(&off), None);
    }

    #[test]
    fn should_give_the_test_server_only_with_test_hooks() {
        let var = vars(&[
            ("DOJI_TEST_HOOKS", "1"),
            ("DOJI_UPDATES_URL", "http://127.0.0.1:5000/latest.json"),
        ]);
        assert_eq!(
            test_endpoint(&var),
            Some("http://127.0.0.1:5000/latest.json".to_string())
        );
        assert_eq!(test_endpoint(&vars(&[("DOJI_TEST_HOOKS", "1")])), None);
    }

    #[test]
    fn should_allow_http_only_through_the_test_server() {
        let shipped: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let updater = &shipped["plugins"]["updater"];
        assert_eq!(updater["requireSignedVersion"], true);
        assert!(
            updater
                .as_object()
                .unwrap()
                .keys()
                .all(|key| !key.starts_with("dangerous"))
        );
        let mut changed = updater.clone();
        point_at(&mut changed, "http://127.0.0.1:5000/latest.json");
        assert_eq!(
            changed["endpoints"],
            serde_json::json!(["http://127.0.0.1:5000/latest.json"])
        );
        assert_eq!(changed["dangerousInsecureTransportProtocol"], true);
        assert_eq!(changed["pubkey"], updater["pubkey"]);
        assert_eq!(changed["requireSignedVersion"], true);
    }

    #[test]
    fn should_point_the_config_at_the_test_server_only_with_test_hooks() {
        let mut config = tauri::Config::default();
        config.plugins.0.insert(
            "updater".to_string(),
            serde_json::json!({ "endpoints": ["https://example.com/latest.json"] }),
        );
        use_test_server(
            &mut config,
            vars(&[("DOJI_UPDATES_URL", "http://127.0.0.1:5000/x")]),
        );
        assert_eq!(
            config.plugins.0["updater"]["endpoints"],
            serde_json::json!(["https://example.com/latest.json"])
        );
        assert!(
            config.plugins.0["updater"]
                .get("dangerousInsecureTransportProtocol")
                .is_none()
        );
        use_test_server(
            &mut config,
            vars(&[
                ("DOJI_TEST_HOOKS", "1"),
                ("DOJI_UPDATES_URL", "http://127.0.0.1:5000/x"),
            ]),
        );
        assert_eq!(
            config.plugins.0["updater"]["endpoints"],
            serde_json::json!(["http://127.0.0.1:5000/x"])
        );
    }

    #[test]
    fn should_install_at_once_only_what_does_not_interrupt_the_app() {
        for bundle in [BundleType::App, BundleType::AppImage] {
            assert_eq!(when_to_install(Some(bundle)), When::Now);
        }
        for bundle in [
            BundleType::Nsis,
            BundleType::Msi,
            BundleType::Deb,
            BundleType::Rpm,
        ] {
            assert_eq!(when_to_install(Some(bundle)), When::OnQuit);
        }
        for bundle in [BundleType::Dmg, BundleType::Pacman] {
            assert_eq!(when_to_install(Some(bundle)), When::Never);
        }
        assert_eq!(when_to_install(None), When::Never);
    }

    #[test]
    fn should_not_handle_the_same_version_twice() {
        let updates = Updates::default();
        assert!(!updates.handled("0.2.0"));
        updates.mark_handled("0.2.0");
        assert!(updates.handled("0.2.0"));
        assert!(!updates.handled("0.3.0"));
        updates.mark_handled("0.3.0");
        assert!(!updates.handled("0.2.0"));
        assert!(updates.handled("0.3.0"));
    }

    #[test]
    fn should_have_nothing_to_install_when_no_update_is_ready() {
        assert!(Updates::default().take_ready().is_none());
    }
}
