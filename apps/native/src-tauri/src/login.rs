use tauri::AppHandle;
#[cfg(not(target_os = "linux"))]
use tauri_plugin_autostart::ManagerExt;

use crate::data::FileError;

pub const HIDDEN_FLAG: &str = "--hidden";

#[cfg(target_os = "linux")]
mod desktop_file {
    use std::path::{Path, PathBuf};

    use crate::data::FileError;

    const NAME: &str = "doji";

    pub fn quoted(text: &str) -> String {
        let mut out = String::from("\"");
        for letter in text.chars() {
            match letter {
                '"' | '`' | '$' => {
                    out.push_str("\\\\");
                    out.push(letter);
                }
                '\\' => out.push_str("\\\\\\\\"),
                '%' => out.push_str("%%"),
                _ => out.push(letter),
            }
        }
        out.push('"');
        out
    }

    pub fn program(appimage: Option<String>, exe: PathBuf) -> PathBuf {
        match appimage.filter(|path| Path::new(path).is_absolute()) {
            Some(path) => PathBuf::from(path),
            None => exe,
        }
    }

    pub fn entry(exe: &Path, flag: &str) -> String {
        format!(
            "[Desktop Entry]\nType=Application\nVersion=1.0\nName={NAME}\nComment={NAME} startup script\nExec={} {flag}\nStartupNotify=false\nTerminal=false\n",
            quoted(&exe.to_string_lossy())
        )
    }

    pub fn folder_from(var: impl Fn(&str) -> Option<String>) -> Option<PathBuf> {
        let filled = |name: &str| var(name).filter(|value| !value.is_empty());
        match filled("XDG_CONFIG_HOME") {
            Some(config) if Path::new(&config).is_absolute() => Some(PathBuf::from(config)),
            _ => filled("HOME").map(|home| PathBuf::from(home).join(".config")),
        }
    }

    fn file() -> Result<PathBuf, FileError> {
        folder_from(|name| std::env::var(name).ok())
            .map(|folder| folder.join("autostart").join(format!("{NAME}.desktop")))
            .ok_or_else(|| FileError::other("there is no folder for the login entry"))
    }

    pub fn is_on() -> Result<bool, FileError> {
        Ok(file()?.exists())
    }

    pub fn set(on: bool) -> Result<(), FileError> {
        let file = file()?;
        let other = |error: std::io::Error| FileError::other(error.to_string());
        if !on {
            return match std::fs::remove_file(&file) {
                Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(other(error)),
                _ => Ok(()),
            };
        }
        let exe = program(
            std::env::var("APPIMAGE").ok(),
            std::env::current_exe().map_err(other)?,
        );
        if let Some(folder) = file.parent() {
            std::fs::create_dir_all(folder).map_err(other)?;
        }
        std::fs::write(&file, entry(&exe, super::HIDDEN_FLAG)).map_err(other)
    }
}

#[cfg(target_os = "linux")]
pub fn is_on(_app: &AppHandle) -> Result<bool, FileError> {
    desktop_file::is_on()
}

#[cfg(target_os = "linux")]
pub fn set(app: &AppHandle, on: bool) -> Result<bool, FileError> {
    desktop_file::set(on)?;
    is_on(app)
}

#[cfg(not(target_os = "linux"))]
pub fn is_on(app: &AppHandle) -> Result<bool, FileError> {
    app.autolaunch()
        .is_enabled()
        .map_err(|error| FileError::other(error.to_string()))
}

#[cfg(not(target_os = "linux"))]
pub fn set(app: &AppHandle, on: bool) -> Result<bool, FileError> {
    let launcher = app.autolaunch();
    let done = if on {
        launcher.enable()
    } else {
        launcher.disable()
    };
    done.map_err(|error| FileError::other(error.to_string()))?;
    is_on(app)
}

#[tauri::command]
pub fn start_at_login(app: AppHandle) -> Result<bool, FileError> {
    is_on(&app)
}

#[tauri::command]
pub fn set_start_at_login(app: AppHandle, on: bool) -> Result<bool, FileError> {
    set(&app, on)
}

pub fn started_hidden(args: impl IntoIterator<Item = String>) -> bool {
    args.into_iter().any(|argument| argument == HIDDEN_FLAG)
}

#[cfg(test)]
mod tests {
    #[cfg(target_os = "linux")]
    use std::path::Path;

    use super::*;

    #[cfg(target_os = "linux")]
    #[test]
    fn should_quote_the_program_of_the_login_entry() {
        use std::path::Path;
        let entry = desktop_file::entry(Path::new("/opt/my apps/doji"), HIDDEN_FLAG);
        assert!(entry.contains("\nExec=\"/opt/my apps/doji\" --hidden\n"));
        assert_eq!(
            desktop_file::quoted("a\"b$c`d\\e%f"),
            "\"a\\\\\"b\\\\$c\\\\`d\\\\\\\\e%%f\""
        );
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn should_start_the_appimage_and_not_its_temporary_mount() {
        let mount = std::path::PathBuf::from("/tmp/.mount_doji/usr/bin/doji");
        let image = Some("/home/ana/Apps/doji.AppImage".to_string());
        assert_eq!(
            desktop_file::program(image, mount.clone()),
            Path::new("/home/ana/Apps/doji.AppImage")
        );
        assert_eq!(desktop_file::program(None, mount.clone()), mount);
        assert_eq!(
            desktop_file::program(Some("doji.AppImage".to_string()), mount.clone()),
            mount
        );
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn should_put_the_login_entry_where_the_desktop_looks() {
        let vars = |pairs: &'static [(&'static str, &'static str)]| {
            move |name: &str| {
                pairs
                    .iter()
                    .find(|(key, _)| *key == name)
                    .map(|(_, value)| value.to_string())
            }
        };
        let both = vars(&[("XDG_CONFIG_HOME", "/cfg"), ("HOME", "/home/ana")]);
        assert_eq!(desktop_file::folder_from(both).unwrap(), Path::new("/cfg"));
        let relative = vars(&[("XDG_CONFIG_HOME", "cfg"), ("HOME", "/home/ana")]);
        assert_eq!(
            desktop_file::folder_from(relative).unwrap(),
            Path::new("/home/ana/.config")
        );
        let home = vars(&[("HOME", "/home/ana")]);
        assert_eq!(
            desktop_file::folder_from(home).unwrap(),
            Path::new("/home/ana/.config")
        );
        assert!(desktop_file::folder_from(vars(&[])).is_none());
    }

    #[test]
    fn should_tell_a_start_at_login_from_the_flag() {
        let args = |list: &[&str]| list.iter().map(|item| item.to_string()).collect::<Vec<_>>();
        assert!(started_hidden(args(&["doji", "--hidden"])));
        assert!(!started_hidden(args(&["doji"])));
        assert!(!started_hidden(args(&["doji", "--hidden-not"])));
    }
}
