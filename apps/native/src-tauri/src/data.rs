use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::UNIX_EPOCH;

use serde::{Deserialize, Serialize};
use tauri::ipc::Response;
use tauri::{AppHandle, Manager, State};

const SECRETS: [&str; 3] = ["telegram", "backup", "google"];

static WRITES: Mutex<()> = Mutex::new(());

#[derive(Debug, Serialize, PartialEq)]
pub struct FileError {
    kind: &'static str,
    message: String,
}

impl FileError {
    fn missing(name: &str) -> Self {
        Self {
            kind: "missing",
            message: format!("{name} does not exist"),
        }
    }

    pub(crate) fn refused(message: impl Into<String>) -> Self {
        Self {
            kind: "refused",
            message: message.into(),
        }
    }

    pub fn other(message: impl Into<String>) -> Self {
        Self {
            kind: "failed",
            message: message.into(),
        }
    }

    fn failed(error: &io::Error) -> Self {
        Self {
            kind: "failed",
            message: error.to_string(),
        }
    }

    pub fn is_missing(&self) -> bool {
        self.kind == "missing"
    }

    pub fn message(&self) -> &str {
        &self.message
    }

    fn from_io(error: io::Error, name: &str) -> Self {
        if error.kind() == io::ErrorKind::NotFound {
            Self::missing(name)
        } else {
            Self::failed(&error)
        }
    }
}

#[derive(Default)]
pub struct DataFolder(Mutex<Option<PathBuf>>);

impl DataFolder {
    pub fn choose(&self, folder: &str) -> Result<PathBuf, FileError> {
        let path = PathBuf::from(folder);
        if !path.is_absolute() {
            return Err(FileError::refused("the data folder must be a full path"));
        }
        let mut chosen = self
            .0
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        match chosen.as_ref() {
            Some(current) if *current == path => Ok(path),
            Some(_) => Err(FileError::refused("the data folder is already chosen")),
            None => {
                fs::create_dir_all(&path).map_err(|error| FileError::failed(&error))?;
                *chosen = Some(path.clone());
                Ok(path)
            }
        }
    }

    pub(crate) fn root(&self) -> Result<PathBuf, FileError> {
        let chosen = self
            .0
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        chosen
            .clone()
            .ok_or_else(|| FileError::refused("the data folder is not chosen yet"))
    }
}

#[derive(Debug, Serialize)]
pub struct LaunchEnv {
    #[serde(rename = "APPDATA", skip_serializing_if = "Option::is_none")]
    appdata: Option<String>,
    #[serde(rename = "XDG_DATA_HOME", skip_serializing_if = "Option::is_none")]
    xdg_data_home: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Launch {
    system: &'static str,
    home: String,
    env: LaunchEnv,
    data_dir: Option<String>,
    offline: bool,
    test_hooks: bool,
    google_api: Option<String>,
}

fn system_name(os: &str) -> Result<&'static str, FileError> {
    match os {
        "macos" => Ok("macos"),
        "windows" => Ok("windows"),
        "linux" => Ok("linux"),
        other => Err(FileError::refused(format!("doji does not run on {other}"))),
    }
}

pub fn test_google_api(var: impl Fn(&str) -> Option<String>) -> Option<String> {
    let on = var("DOJI_TEST_HOOKS").as_deref() == Some("1");
    var("DOJI_GOOGLE_API")
        .map(|api| api.trim_end_matches('/').to_string())
        .filter(|api| on && !api.is_empty())
}

pub fn launch_from(
    os: &str,
    home: &Path,
    var: impl Fn(&str) -> Option<String>,
) -> Result<Launch, FileError> {
    let filled = |name: &str| var(name).filter(|value| !value.is_empty());
    Ok(Launch {
        system: system_name(os)?,
        home: home.to_string_lossy().into_owned(),
        env: LaunchEnv {
            appdata: filled("APPDATA"),
            xdg_data_home: filled("XDG_DATA_HOME"),
        },
        data_dir: filled("DOJI_DATA_DIR"),
        offline: filled("DOJI_OFFLINE").is_some(),
        test_hooks: var("DOJI_TEST_HOOKS").as_deref() == Some("1"),
        google_api: test_google_api(&var),
    })
}

#[tauri::command]
pub async fn launch(app: AppHandle) -> Result<Launch, FileError> {
    let home = app
        .path()
        .home_dir()
        .map_err(|error| FileError::refused(error.to_string()))?;
    launch_from(std::env::consts::OS, &home, |name| std::env::var(name).ok())
}

#[tauri::command]
pub async fn use_data_folder(
    folder: String,
    data: State<'_, DataFolder>,
    alerts: State<'_, crate::alerts::Alerts>,
) -> Result<(), FileError> {
    let chosen = data.choose(&folder)?;
    alerts.folder_chosen(&chosen);
    println!("data in {}", chosen.display());
    Ok(())
}

fn is_name_part(part: &str) -> bool {
    !part.is_empty() && part != "." && part != ".."
}

pub fn resolve(root: &Path, name: &str) -> Result<PathBuf, FileError> {
    let forbidden = name.starts_with('/') || name.contains(['\\', ':', '\0']);
    if name.is_empty() || forbidden || !name.split('/').all(is_name_part) {
        return Err(FileError::refused(format!(
            "\"{name}\" is not a name of the data folder"
        )));
    }
    Ok(name
        .split('/')
        .fold(root.to_path_buf(), |path, part| path.join(part)))
}

fn resolve_folder(root: &Path, folder: &str) -> Result<PathBuf, FileError> {
    if folder.is_empty() {
        Ok(root.to_path_buf())
    } else {
        resolve(root, folder)
    }
}

fn temporary_of(file: &Path) -> PathBuf {
    let mut name = file.as_os_str().to_owned();
    name.push(".tmp");
    PathBuf::from(name)
}

fn create_temporary(temporary: &Path, mode: Option<u32>) -> io::Result<File> {
    #[cfg(unix)]
    if let Some(mode) = mode {
        use std::os::unix::fs::OpenOptionsExt;
        // The mode only counts for a file this call creates, so one left behind goes first.
        let _ = fs::remove_file(temporary);
        return OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(mode)
            .open(temporary);
    }
    let _ = mode;
    OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(true)
        .open(temporary)
}

pub fn write_file(
    root: &Path,
    name: &str,
    bytes: &[u8],
    flushed: bool,
    mode: Option<u32>,
) -> Result<(), FileError> {
    let file = resolve(root, name)?;
    let _writing = WRITES
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let put = || -> io::Result<()> {
        if let Some(folder) = file.parent() {
            fs::create_dir_all(folder)?;
        }
        let temporary = temporary_of(&file);
        let mut handle = create_temporary(&temporary, mode)?;
        handle.write_all(bytes)?;
        if flushed {
            handle.sync_all()?;
        }
        drop(handle);
        fs::rename(&temporary, &file)
    };
    put().map_err(|error| FileError::failed(&error))
}

pub fn read_file(root: &Path, name: &str) -> Result<Vec<u8>, FileError> {
    fs::read(resolve(root, name)?).map_err(|error| FileError::from_io(error, name))
}

pub fn copy_file(root: &Path, from: &str, to: &str) -> Result<(), FileError> {
    let (source, target) = (resolve(root, from)?, resolve(root, to)?);
    fs::copy(source, target)
        .map(|_| ())
        .map_err(|error| FileError::from_io(error, from))
}

pub fn remove_file(root: &Path, name: &str) -> Result<(), FileError> {
    match fs::remove_file(resolve(root, name)?) {
        Err(error) if error.kind() != io::ErrorKind::NotFound => Err(FileError::failed(&error)),
        _ => Ok(()),
    }
}

pub fn list_files(root: &Path, folder: &str) -> Result<Vec<String>, FileError> {
    let entries = match fs::read_dir(resolve_folder(root, folder)?) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        other => other.map_err(|error| FileError::failed(&error))?,
    };
    entries
        .map(|entry| entry.map(|found| found.file_name().to_string_lossy().into_owned()))
        .collect::<io::Result<Vec<_>>>()
        .map_err(|error| FileError::failed(&error))
}

pub fn changed_at(root: &Path, name: &str) -> Result<Option<f64>, FileError> {
    match fs::metadata(resolve(root, name)?) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(FileError::failed(&error)),
        Ok(found) => {
            let since = found
                .modified()
                .and_then(|time| time.duration_since(UNIX_EPOCH).map_err(io::Error::other));
            since
                .map(|elapsed| Some(elapsed.as_secs_f64() * 1000.0))
                .map_err(|error| FileError::failed(&error))
        }
    }
}

fn secret_file(name: &str) -> Result<String, FileError> {
    if SECRETS.contains(&name) {
        Ok(format!("{name}.json"))
    } else {
        Err(FileError::refused(format!("\"{name}\" is not a secret")))
    }
}

pub fn load_secret(root: &Path, name: &str) -> Result<String, FileError> {
    let bytes = read_file(root, &secret_file(name)?)?;
    String::from_utf8(bytes)
        .map_err(|error| FileError::failed(&io::Error::new(io::ErrorKind::InvalidData, error)))
}

pub fn save_secret(root: &Path, name: &str, text: &str) -> Result<(), FileError> {
    // The Google session is for its owner alone to read. The other keys keep the mode every file of doji has.
    let mode = (name == "google").then_some(0o600);
    write_file(root, &secret_file(name)?, text.as_bytes(), true, mode)
}

pub fn clear_secret(root: &Path, name: &str) -> Result<(), FileError> {
    remove_file(root, &secret_file(name)?)
}

#[derive(Deserialize)]
#[serde(untagged)]
pub enum Content {
    Text(String),
    Bytes(Vec<u8>),
}

impl Content {
    fn as_bytes(&self) -> &[u8] {
        match self {
            Content::Text(text) => text.as_bytes(),
            Content::Bytes(bytes) => bytes,
        }
    }
}

// The work on the disk waits for it (and for the lock of the writes), so it does not run on the threads that also serve
// the HTTP and the websocket plugins.
pub(crate) async fn blocking<Done>(
    work: impl FnOnce() -> Result<Done, FileError> + Send + 'static,
) -> Result<Done, FileError>
where
    Done: Send + 'static,
{
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|error| FileError {
            kind: "failed",
            message: error.to_string(),
        })?
}

#[tauri::command]
pub async fn files_read(name: String, data: State<'_, DataFolder>) -> Result<Response, FileError> {
    let root = data.root()?;
    blocking(move || read_file(&root, &name))
        .await
        .map(Response::new)
}

#[tauri::command]
pub async fn files_write(
    name: String,
    content: Content,
    flushed: bool,
    data: State<'_, DataFolder>,
) -> Result<(), FileError> {
    let root = data.root()?;
    blocking(move || write_file(&root, &name, content.as_bytes(), flushed, None)).await
}

#[tauri::command]
pub async fn files_copy(
    from: String,
    to: String,
    data: State<'_, DataFolder>,
) -> Result<(), FileError> {
    let root = data.root()?;
    blocking(move || copy_file(&root, &from, &to)).await
}

#[tauri::command]
pub async fn files_remove(name: String, data: State<'_, DataFolder>) -> Result<(), FileError> {
    let root = data.root()?;
    blocking(move || remove_file(&root, &name)).await
}

#[tauri::command]
pub async fn files_list(
    folder: String,
    data: State<'_, DataFolder>,
) -> Result<Vec<String>, FileError> {
    let root = data.root()?;
    blocking(move || list_files(&root, &folder)).await
}

#[tauri::command]
pub async fn files_changed_at(
    name: String,
    data: State<'_, DataFolder>,
) -> Result<Option<f64>, FileError> {
    let root = data.root()?;
    blocking(move || changed_at(&root, &name)).await
}

#[tauri::command]
pub async fn secret_load(name: String, data: State<'_, DataFolder>) -> Result<String, FileError> {
    let root = data.root()?;
    blocking(move || load_secret(&root, &name)).await
}

#[tauri::command]
pub async fn secret_save(
    name: String,
    text: String,
    data: State<'_, DataFolder>,
) -> Result<(), FileError> {
    let root = data.root()?;
    blocking(move || save_secret(&root, &name, &text)).await
}

#[tauri::command]
pub async fn secret_clear(name: String, data: State<'_, DataFolder>) -> Result<(), FileError> {
    let root = data.root()?;
    blocking(move || clear_secret(&root, &name)).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;
    use tempfile::tempdir;

    fn kind_of<T: std::fmt::Debug>(result: Result<T, FileError>) -> &'static str {
        result.unwrap_err().kind
    }

    #[test]
    fn should_refuse_a_name_that_leaves_the_folder_or_is_not_one() {
        let root = Path::new("/data");
        for name in [
            "",
            "..",
            ".",
            "a/../b",
            "a//b",
            "a/",
            "/etc/passwd",
            "a\\b",
            "C:x",
            "a:b",
            "a\0b",
        ] {
            assert_eq!(kind_of(resolve(root, name)), "refused", "{name:?}");
        }
    }

    #[test]
    fn should_join_the_parts_of_a_name_below_the_folder() {
        let root = Path::new("/data");
        assert_eq!(
            resolve(root, "state.json").unwrap(),
            root.join("state.json")
        );
        assert_eq!(
            resolve(root, "cache/AAPL%5E.json").unwrap(),
            root.join("cache").join("AAPL%5E.json")
        );
        assert_eq!(
            resolve(root, "state.json.bak-2026-12-03-101500").unwrap(),
            root.join("state.json.bak-2026-12-03-101500")
        );
    }

    #[test]
    fn should_write_and_read_a_file_making_its_folders() {
        let dir = tempdir().unwrap();
        write_file(dir.path(), "cache/news/a.json", b"text", true, None).unwrap();
        write_file(dir.path(), "cache/news/b.bin", &[0, 255, 7], false, None).unwrap();
        assert_eq!(read_file(dir.path(), "cache/news/a.json").unwrap(), b"text");
        assert_eq!(
            read_file(dir.path(), "cache/news/b.bin").unwrap(),
            vec![0, 255, 7]
        );
    }

    #[test]
    fn should_replace_a_file_and_leave_no_temporary_one() {
        let dir = tempdir().unwrap();
        for flushed in [true, false] {
            write_file(dir.path(), "state.json", b"one", flushed, None).unwrap();
            write_file(dir.path(), "state.json", b"two", flushed, None).unwrap();
            assert_eq!(read_file(dir.path(), "state.json").unwrap(), b"two");
            assert_eq!(
                list_files(dir.path(), "").unwrap(),
                vec!["state.json".to_string()]
            );
        }
    }

    #[test]
    fn should_say_a_file_is_missing() {
        let dir = tempdir().unwrap();
        assert_eq!(kind_of(read_file(dir.path(), "nothing.json")), "missing");
        assert_eq!(
            kind_of(copy_file(dir.path(), "nothing.json", "other.json")),
            "missing"
        );
        assert_eq!(changed_at(dir.path(), "nothing.json").unwrap(), None);
    }

    #[test]
    fn should_copy_byte_for_byte() {
        let dir = tempdir().unwrap();
        write_file(dir.path(), "state.json", &[1, 2, 3], true, None).unwrap();
        copy_file(dir.path(), "state.json", "state.json.bak").unwrap();
        assert_eq!(
            read_file(dir.path(), "state.json.bak").unwrap(),
            vec![1, 2, 3]
        );
    }

    #[test]
    fn should_remove_a_file_also_when_it_is_missing() {
        let dir = tempdir().unwrap();
        write_file(dir.path(), "a.json", b"a", false, None).unwrap();
        remove_file(dir.path(), "a.json").unwrap();
        remove_file(dir.path(), "a.json").unwrap();
        assert_eq!(list_files(dir.path(), "").unwrap(), Vec::<String>::new());
    }

    #[test]
    fn should_list_a_folder_the_top_one_and_one_that_is_missing() {
        let dir = tempdir().unwrap();
        write_file(dir.path(), "state.json", b"s", false, None).unwrap();
        write_file(dir.path(), "cache/a.json", b"a", false, None).unwrap();
        let mut top = list_files(dir.path(), "").unwrap();
        top.sort();
        assert_eq!(top, vec!["cache".to_string(), "state.json".to_string()]);
        assert_eq!(
            list_files(dir.path(), "cache").unwrap(),
            vec!["a.json".to_string()]
        );
        assert_eq!(
            list_files(dir.path(), "nothing").unwrap(),
            Vec::<String>::new()
        );
    }

    #[test]
    fn should_tell_when_a_file_was_written_in_milliseconds() {
        let dir = tempdir().unwrap();
        write_file(dir.path(), "state.json", b"s", false, None).unwrap();
        let at = changed_at(dir.path(), "state.json").unwrap().unwrap();
        let now = std::time::SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_secs_f64()
            * 1000.0;
        assert!((now - at).abs() < 60_000.0, "{at} against {now}");
    }

    #[test]
    fn should_say_a_secret_is_missing_and_refuse_one_it_does_not_know() {
        let dir = tempdir().unwrap();
        assert_eq!(kind_of(load_secret(dir.path(), "telegram")), "missing");
        for name in ["state", "../google", "Google", ""] {
            assert_eq!(
                kind_of(load_secret(dir.path(), name)),
                "refused",
                "{name:?}"
            );
            assert_eq!(
                kind_of(save_secret(dir.path(), name, "{}")),
                "refused",
                "{name:?}"
            );
            assert_eq!(
                kind_of(clear_secret(dir.path(), name)),
                "refused",
                "{name:?}"
            );
        }
    }

    #[test]
    fn should_save_load_and_clear_a_secret() {
        let dir = tempdir().unwrap();
        save_secret(dir.path(), "backup", "{\"key\":1}").unwrap();
        assert_eq!(load_secret(dir.path(), "backup").unwrap(), "{\"key\":1}");
        assert_eq!(
            read_file(dir.path(), "backup.json").unwrap(),
            b"{\"key\":1}"
        );
        clear_secret(dir.path(), "backup").unwrap();
        clear_secret(dir.path(), "backup").unwrap();
        assert_eq!(kind_of(load_secret(dir.path(), "backup")), "missing");
    }

    #[cfg(unix)]
    #[test]
    fn should_keep_the_google_session_for_its_owner_alone() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempdir().unwrap();
        fs::write(dir.path().join("google.json.tmp"), "left behind").unwrap();
        fs::set_permissions(
            dir.path().join("google.json.tmp"),
            fs::Permissions::from_mode(0o644),
        )
        .unwrap();
        save_secret(dir.path(), "google", "{}").unwrap();
        save_secret(dir.path(), "google", "{\"a\":1}").unwrap();
        let mode = fs::metadata(dir.path().join("google.json"))
            .unwrap()
            .permissions()
            .mode();
        assert_eq!(mode & 0o777, 0o600);
        assert_eq!(load_secret(dir.path(), "google").unwrap(), "{\"a\":1}");
    }

    #[test]
    fn should_refuse_a_data_folder_that_is_not_a_full_path() {
        assert_eq!(kind_of(DataFolder::default().choose("data")), "refused");
        assert_eq!(kind_of(DataFolder::default().choose("")), "refused");
    }

    #[test]
    fn should_choose_the_data_folder_once() {
        let dir = tempdir().unwrap();
        let (first, second) = (dir.path().join("one"), dir.path().join("two"));
        let data = DataFolder::default();
        assert_eq!(kind_of(data.root()), "refused");
        assert_eq!(data.choose(first.to_str().unwrap()).unwrap(), first);
        assert!(first.is_dir());
        assert_eq!(data.choose(first.to_str().unwrap()).unwrap(), first);
        assert_eq!(kind_of(data.choose(second.to_str().unwrap())), "refused");
        assert!(!second.exists());
        assert_eq!(data.root().unwrap(), first);
    }

    #[test]
    fn should_read_how_the_app_was_launched() {
        let vars: HashMap<&str, &str> = HashMap::from([
            ("XDG_DATA_HOME", "/share"),
            ("APPDATA", ""),
            ("DOJI_DATA_DIR", "/tmp/doji"),
            ("DOJI_OFFLINE", "1"),
            ("DOJI_TEST_HOOKS", "1"),
        ]);
        let launch = launch_from("linux", Path::new("/home/ana"), |name| {
            vars.get(name).map(|value| value.to_string())
        })
        .unwrap();
        let text = serde_json::to_value(&launch).unwrap();
        assert_eq!(
            text,
            serde_json::json!({
                "system": "linux",
                "home": "/home/ana",
                "env": { "XDG_DATA_HOME": "/share" },
                "dataDir": "/tmp/doji",
                "offline": true,
                "testHooks": true,
                "googleApi": null
            })
        );
    }

    #[test]
    fn should_launch_online_with_the_default_folder_when_nothing_is_set() {
        let launch = launch_from("macos", Path::new("/Users/ana"), |_| None).unwrap();
        let text = serde_json::to_value(&launch).unwrap();
        assert_eq!(text["dataDir"], serde_json::Value::Null);
        assert_eq!(text["offline"], false);
        assert_eq!(text["testHooks"], false);
        assert_eq!(
            kind_of(launch_from("freebsd", Path::new("/home/ana"), |_| None)),
            "refused"
        );
    }

    #[test]
    fn should_only_honour_the_google_address_with_test_hooks() {
        let vars = |hooks: Option<&'static str>, api: &'static str| {
            move |name: &str| match name {
                "DOJI_TEST_HOOKS" => hooks.map(str::to_string),
                "DOJI_GOOGLE_API" => Some(api.to_string()),
                _ => None,
            }
        };
        assert_eq!(
            test_google_api(vars(Some("1"), "http://127.0.0.1:5000/")),
            Some("http://127.0.0.1:5000".to_string())
        );
        assert_eq!(test_google_api(vars(None, "http://127.0.0.1:5000")), None);
        assert_eq!(
            test_google_api(vars(Some("0"), "http://127.0.0.1:5000")),
            None
        );
        assert_eq!(test_google_api(vars(Some("1"), "")), None);
        let launch = launch_from(
            "macos",
            Path::new("/Users/ana"),
            vars(Some("1"), "http://127.0.0.1:5000"),
        )
        .unwrap();
        assert_eq!(
            serde_json::to_value(&launch).unwrap()["googleApi"],
            "http://127.0.0.1:5000"
        );
        let plain = launch_from(
            "macos",
            Path::new("/Users/ana"),
            vars(None, "http://127.0.0.1:5000"),
        )
        .unwrap();
        assert_eq!(
            serde_json::to_value(&plain).unwrap()["googleApi"],
            serde_json::Value::Null
        );
    }

    #[test]
    fn should_read_a_write_that_comes_as_text_or_as_bytes() {
        let text: Content = serde_json::from_str("\"hello\"").unwrap();
        let bytes: Content = serde_json::from_str("[104, 105]").unwrap();
        assert_eq!(text.as_bytes(), b"hello");
        assert_eq!(bytes.as_bytes(), b"hi");
    }
}
