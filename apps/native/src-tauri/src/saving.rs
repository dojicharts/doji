use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use tauri::{AppHandle, Manager, State, WebviewWindow};
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};

use crate::data::{FileError, blocking};

const FALLBACK_NAME: &str = "doji";

pub fn file_name(name: &str) -> String {
    let last = name.rsplit(['/', '\\']).next().unwrap_or_default();
    let cleaned: String = last
        .chars()
        .map(|letter| {
            if letter.is_control() || "<>:\"/\\|?*".contains(letter) {
                '-'
            } else {
                letter
            }
        })
        .collect();
    let trimmed = cleaned.trim().trim_end_matches(['.', ' ']);
    if trimmed.is_empty() {
        FALLBACK_NAME.to_string()
    } else {
        trimmed.to_string()
    }
}

pub fn extension_of(name: &str) -> Option<String> {
    let (stem, extension) = name.rsplit_once('.')?;
    let fits = (1..=8).contains(&extension.len())
        && extension
            .chars()
            .all(|letter| letter.is_ascii_alphanumeric());
    (!stem.is_empty() && fits).then(|| extension.to_ascii_lowercase())
}

pub fn decode(content: &str) -> Result<Vec<u8>, FileError> {
    STANDARD
        .decode(content)
        .map_err(|_| FileError::refused("the file is not base64"))
}

pub fn test_folder(var: impl Fn(&str) -> Option<String>) -> Option<PathBuf> {
    let on = var("DOJI_TEST_HOOKS").as_deref() == Some("1");
    var("DOJI_SAVE_DIR")
        .filter(|folder| on && !folder.is_empty())
        .map(PathBuf::from)
        .filter(|folder| folder.is_absolute())
}

pub fn write_whole(path: &Path, bytes: &[u8]) -> Result<(), FileError> {
    let mut file = OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(true)
        .open(path)
        .map_err(|error| FileError::other(error.to_string()))?;
    file.write_all(bytes)
        .and_then(|()| file.sync_all())
        .map_err(|error| {
            drop(file);
            let _ = fs::remove_file(path);
            FileError::other(error.to_string())
        })
}

#[derive(Default)]
pub struct Saving(AtomicBool);

pub struct Asking<'a>(&'a AtomicBool);

impl Saving {
    fn ask(&self) -> Option<Asking<'_>> {
        self.0
            .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .ok()
            .map(|_| Asking(&self.0))
    }
}

impl Drop for Asking<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}

async fn ask_where(app: &AppHandle, window: &WebviewWindow, name: &str) -> Option<PathBuf> {
    let mut dialog = app.dialog().file().set_parent(window).set_file_name(name);
    if let Ok(downloads) = app.path().download_dir() {
        dialog = dialog.set_directory(downloads);
    }
    if let Some(extension) = extension_of(name) {
        dialog = dialog.add_filter(extension.to_uppercase(), &[extension.as_str()]);
    }
    let (sender, receiver) = tokio::sync::oneshot::channel();
    dialog.save_file(move |path| {
        let _ = sender.send(path);
    });
    receiver
        .await
        .ok()
        .flatten()
        .and_then(|path| path.into_path().ok())
}

pub fn failure_text(template: &str, name: &str, message: &str) -> String {
    let mut text = String::new();
    let mut rest = template;
    while let Some(at) = rest.find('{') {
        text.push_str(&rest[..at]);
        let hole = &rest[at..];
        if let Some(after) = hole.strip_prefix("{name}") {
            text.push_str(name);
            rest = after;
        } else if let Some(after) = hole.strip_prefix("{message}") {
            text.push_str(message);
            rest = after;
        } else {
            text.push('{');
            rest = &hole[1..];
        }
    }
    text.push_str(rest);
    text
}

fn tell_failure(
    app: &AppHandle,
    window: &WebviewWindow,
    failed: &str,
    name: &str,
    error: &FileError,
) {
    if crate::test_hooks_on() {
        println!("save failed: {}", error.message());
        return;
    }
    app.dialog()
        .message(failure_text(failed, name, error.message()))
        .kind(MessageDialogKind::Error)
        .title("doji")
        .parent(window)
        .show(|_| {});
}

#[tauri::command]
pub async fn save_file(
    app: AppHandle,
    window: WebviewWindow,
    name: String,
    content: String,
    failed: String,
    saving: State<'_, Saving>,
) -> Result<bool, FileError> {
    let bytes = decode(&content)?;
    let name = file_name(&name);
    let Some(_asking) = saving.ask() else {
        return Ok(false);
    };
    let chosen = match test_folder(|var| std::env::var(var).ok()) {
        Some(folder) => Some(folder.join(&name)),
        None => ask_where(&app, &window, &name).await,
    };
    let Some(path) = chosen else {
        return Ok(false);
    };
    let size = bytes.len();
    let saved = path
        .file_name()
        .map(|file| file.to_string_lossy().into_owned())
        .unwrap_or(name);
    match blocking(move || write_whole(&path, &bytes)).await {
        Ok(()) => {
            println!("saved: {saved} ({size} bytes)");
            Ok(true)
        }
        Err(error) => {
            tell_failure(&app, &window, &failed, &saved, &error);
            Err(error)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn should_keep_only_the_name_of_the_file_and_clean_it() {
        assert_eq!(file_name("../../etc/passwd"), "passwd");
        assert_eq!(file_name("a\\b.csv"), "b.csv");
        assert_eq!(file_name("Mis: acciones?.csv"), "Mis- acciones-.csv");
        assert_eq!(file_name("lista. "), "lista");
        assert_eq!(file_name("  "), "doji");
        assert_eq!(file_name(""), "doji");
        assert_eq!(file_name("dir/"), "doji");
        assert_eq!(file_name("Lista ñ.csv"), "Lista ñ.csv");
        assert_eq!(file_name("a\u{7}b\nc.txt"), "a-b-c.txt");
    }

    #[test]
    fn should_find_the_extension_to_keep() {
        assert_eq!(extension_of("lista.json"), Some("json".to_string()));
        assert_eq!(extension_of("Mine.csv"), Some("csv".to_string()));
        assert_eq!(extension_of("X.PNG"), Some("png".to_string()));
        assert_eq!(extension_of("noext"), None);
        assert_eq!(extension_of(".hidden"), None);
        assert_eq!(extension_of("a.toolongext1"), None);
        assert_eq!(extension_of("a.b c"), None);
        assert_eq!(extension_of("a."), None);
    }

    #[test]
    fn should_fill_the_name_and_the_reason_in_the_text_of_the_page() {
        assert_eq!(
            failure_text(
                "doji no pudo guardar {name}: {message}",
                "ñ.csv",
                "Permission denied"
            ),
            "doji no pudo guardar ñ.csv: Permission denied"
        );
        assert_eq!(
            failure_text("{message} ({name}) {name}", "a{message}", "b"),
            "b (a{message}) a{message}"
        );
    }

    #[test]
    fn should_decode_base64_and_refuse_what_is_not() {
        assert_eq!(decode("aG9sYQ==").unwrap(), b"hola");
        assert_eq!(decode("").unwrap(), Vec::<u8>::new());
        assert_eq!(
            decode("no es base64!").unwrap_err().message(),
            "the file is not base64"
        );
    }

    #[test]
    fn should_only_save_without_asking_with_test_hooks_and_a_full_path() {
        let vars = |hooks: Option<&'static str>, folder: &str| {
            let folder = folder.to_string();
            move |name: &str| match name {
                "DOJI_TEST_HOOKS" => hooks.map(str::to_string),
                "DOJI_SAVE_DIR" => Some(folder.clone()),
                _ => None,
            }
        };
        let full = Path::new(if cfg!(windows) { "C:\\saved" } else { "/saved" });
        let text = full.to_str().unwrap();
        assert_eq!(test_folder(vars(Some("1"), text)), Some(full.to_path_buf()));
        assert_eq!(test_folder(vars(None, text)), None);
        assert_eq!(test_folder(vars(Some("0"), text)), None);
        assert_eq!(test_folder(vars(Some("1"), "saved")), None);
        assert_eq!(test_folder(vars(Some("1"), "")), None);
    }

    #[test]
    fn should_write_the_whole_file_and_leave_no_temporary_one() {
        let dir = tempdir().unwrap();
        let bytes: Vec<u8> = (0..1_500_000u32).map(|index| (index % 251) as u8).collect();
        let file = dir.path().join("grafico.png");
        write_whole(&file, &bytes).unwrap();
        assert_eq!(std::fs::read(&file).unwrap(), bytes);
        write_whole(&file, b"short").unwrap();
        assert_eq!(std::fs::read(&file).unwrap(), b"short");
        let names: Vec<_> = std::fs::read_dir(dir.path())
            .unwrap()
            .map(|entry| entry.unwrap().file_name())
            .collect();
        assert_eq!(names, vec![std::ffi::OsString::from("grafico.png")]);
    }

    #[test]
    fn should_write_only_the_file_that_was_chosen() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("Mine.csv");
        std::fs::write(dir.path().join("Mine.csv.tmp"), b"keep").unwrap();
        write_whole(&file, b"Symbol\n").unwrap();
        assert_eq!(std::fs::read(&file).unwrap(), b"Symbol\n");
        assert_eq!(
            std::fs::read(dir.path().join("Mine.csv.tmp")).unwrap(),
            b"keep"
        );
    }

    #[test]
    fn should_touch_nothing_else_when_the_file_cannot_be_opened() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("a.txt");
        std::fs::write(&file, b"old").unwrap();
        assert!(write_whole(&dir.path().join("missing").join("a.txt"), b"new").is_err());
        assert_eq!(std::fs::read(&file).unwrap(), b"old");
    }

    #[test]
    fn should_say_it_failed_when_the_folder_cannot_be_written() {
        let dir = tempdir().unwrap();
        let blocked = dir.path().join("file");
        std::fs::write(&blocked, b"x").unwrap();
        let error = write_whole(&blocked.join("inside.txt"), b"x").unwrap_err();
        assert!(!error.message().is_empty());
    }

    #[test]
    fn should_ask_where_to_save_only_once_at_a_time() {
        let saving = Saving::default();
        let first = saving.ask();
        assert!(first.is_some());
        assert!(saving.ask().is_none());
        drop(first);
        assert!(saving.ask().is_some());
    }
}
