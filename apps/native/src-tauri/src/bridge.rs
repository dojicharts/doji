use std::io::{self, BufRead, Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use serde_json::Value;
use uuid::Uuid;

use crate::login;
use crate::mcp::{self, ANSWER_WAIT, FILE, SESSION_HEADER};

// The program an AI app runs with `doji --mcp`: MCP over stdio, which passes each message to the app that is open. It
// is not the app: it opens no window, and what it prints is only JSON-RPC, as everything else would reach the AI app.
pub const FLAG: &str = "--mcp";

const START_WAIT: Duration = Duration::from_secs(60);
// A doji that was started and still does not answer is not started again at once.
const START_GAP: Duration = Duration::from_secs(2 * 60);
const CONNECT_WAIT: Duration = Duration::from_secs(5);
const POLL: Duration = Duration::from_millis(100);
const JSON_RPC_ERROR: i64 = -32000;

const NOT_OPENED: &str =
    "doji is not open and could not be opened. Open the doji app and try again.";
const ASLEEP: &str =
    "doji did not answer: its window may be asleep. Open the doji window and try again.";
const LOST: &str = "doji closed before answering: what you asked may already be done. Check it before asking again.";
const TOO_SLOW: &str = "doji took too long to answer. Try again.";

// Where doji keeps its data, with the rules of packages/core/appDataFolder.ts: the bridge must find the file of the app.
pub fn data_folder(
    os: &str,
    home: Option<PathBuf>,
    var: impl Fn(&str) -> Option<String>,
) -> Result<PathBuf, String> {
    let filled = |name: &str| var(name).filter(|value| !value.is_empty());
    if let Some(folder) = filled("DOJI_DATA_DIR") {
        let path = PathBuf::from(folder);
        if !path.is_absolute() {
            return Err("DOJI_DATA_DIR must be a full path".to_string());
        }
        return Ok(path);
    }
    let home = home.map(|home| home.to_string_lossy().into_owned());
    let home = |full: fn(&str) -> bool| match home.as_deref() {
        Some(home) if full(home) => Ok(home.to_string()),
        other => Err(format!(
            "the home folder is not a full path: \"{}\"",
            other.unwrap_or_default()
        )),
    };
    let folder = match os {
        "macos" => format!(
            "{}/Library/Application Support/doji",
            home(is_full_posix)?.trim_end_matches('/')
        ),
        "windows" => {
            let roaming = match filled("APPDATA").filter(|path| is_full_windows(path)) {
                Some(path) => path,
                None => format!(
                    "{}\\AppData\\Roaming",
                    home(is_full_windows)?
                        .replace('/', "\\")
                        .trim_end_matches('\\')
                ),
            };
            format!(
                "{}\\doji",
                roaming.replace('/', "\\").trim_end_matches('\\')
            )
        }
        "linux" => {
            let share = match filled("XDG_DATA_HOME").filter(|path| is_full_posix(path)) {
                Some(path) => path,
                None => format!(
                    "{}/.local/share",
                    home(is_full_posix)?.trim_end_matches('/')
                ),
            };
            format!("{}/doji", share.trim_end_matches('/'))
        }
        other => return Err(format!("doji does not run on {other}")),
    };
    Ok(PathBuf::from(folder))
}

fn is_full_posix(path: &str) -> bool {
    path.starts_with('/')
}

// A drive with its separator, or a network path. "C:data" and "\data" hang on the current folder or drive.
fn is_full_windows(path: &str) -> bool {
    let bytes = path.as_bytes();
    let separator = |at: usize| matches!(bytes.get(at), Some(b'\\' | b'/'));
    let drive = bytes.first().is_some_and(u8::is_ascii_alphabetic)
        && bytes.get(1) == Some(&b':')
        && separator(2);
    drive
        || (separator(0)
            && separator(1)
            && bytes
                .get(2)
                .is_some_and(|byte| !matches!(byte, b'\\' | b'/')))
}

struct Door {
    port: u16,
    token: String,
}

fn read_door(folder: &Path) -> Option<Door> {
    let text = std::fs::read(folder.join(FILE)).ok()?;
    let found: Value = serde_json::from_slice(&text).ok()?;
    Some(Door {
        port: u16::try_from(found.get("port")?.as_u64()?).ok()?,
        token: found.get("token")?.as_str()?.to_string(),
    })
}

enum Failure {
    // Nobody listens where the file says, or not with this token: doji is closed, or the file is old.
    Unreachable,
    // The request may have reached the app, which then went away without answering: it is not sent again, as
    // what it asked for could be done twice.
    Lost,
    Asleep,
    TooSlow,
    Status(u16),
}

enum Posted {
    Answer(u16, String),
    NoConnection,
    Lost,
}

type Starter = Box<dyn Fn() -> io::Result<()> + Send + Sync>;

struct Waits {
    start: Duration,
    gap: Duration,
    answer: Duration,
}

pub struct Bridge {
    folder: PathBuf,
    session: String,
    start: Starter,
    waits: Waits,
    door: Mutex<Option<Door>>,
    // When doji was last started: also what makes the threads that wait for it take turns.
    started: Mutex<Option<Instant>>,
}

impl Bridge {
    fn new(folder: PathBuf, start: Starter, waits: Waits) -> Bridge {
        Bridge {
            folder,
            session: Uuid::new_v4().to_string(),
            start,
            waits,
            door: Mutex::new(None),
            started: Mutex::new(None),
        }
    }

    fn door_address(&self) -> Option<(u16, String)> {
        let mut known = lock(&self.door);
        if known.is_none() {
            *known = read_door(&self.folder);
        }
        known.as_ref().map(|door| (door.port, door.token.clone()))
    }

    fn is_listening(&self) -> bool {
        read_door(&self.folder).is_some_and(|door| {
            TcpStream::connect_timeout(
                &SocketAddr::from((Ipv4Addr::LOCALHOST, door.port)),
                CONNECT_WAIT,
            )
            .is_ok()
        })
    }

    fn attempt(&self, line: &str) -> Result<Option<String>, Failure> {
        let Some((port, token)) = self.door_address() else {
            return Err(Failure::Unreachable);
        };
        let forget = || *lock(&self.door) = None;
        let (status, body) = match post(port, &token, &self.session, line, self.waits.answer) {
            Posted::Answer(status, body) => (status, body),
            Posted::NoConnection => {
                forget();
                return Err(Failure::Unreachable);
            }
            Posted::Lost => {
                forget();
                return Err(Failure::Lost);
            }
        };
        match status {
            200 => Ok(Some(body)),
            202 => Ok(None),
            401 => {
                forget();
                Err(Failure::Unreachable)
            }
            503 if body.contains("asleep") => Err(Failure::Asleep),
            504 => Err(Failure::TooSlow),
            other => Err(Failure::Status(other)),
        }
    }

    // Starts doji hidden, as at login, unless it was started a moment ago, and waits for its door.
    fn ensure_running(&self) -> Result<(), String> {
        let mut started = lock(&self.started);
        if self.is_listening() {
            *lock(&self.door) = None;
            return Ok(());
        }
        if started.is_some_and(|at| at.elapsed() < self.waits.gap) {
            return Err(NOT_OPENED.to_string());
        }
        *started = Some(Instant::now());
        (self.start)().map_err(|error| {
            eprintln!("doji: could not start the app: {error}");
            NOT_OPENED.to_string()
        })?;
        let until = Instant::now() + self.waits.start;
        while Instant::now() < until {
            if self.is_listening() {
                *lock(&self.door) = None;
                return Ok(());
            }
            thread::sleep(POLL);
        }
        Err(NOT_OPENED.to_string())
    }

    // What the app answers to a line, or the sentence that tells the AI why it cannot.
    pub fn send(&self, line: &str) -> Result<Option<String>, String> {
        let first = match self.attempt(line) {
            Err(Failure::Unreachable) => {
                self.ensure_running()?;
                self.attempt(line)
            }
            other => other,
        };
        first.map_err(|failure| match failure {
            Failure::Unreachable => NOT_OPENED.to_string(),
            Failure::Lost => LOST.to_string(),
            Failure::Asleep => ASLEEP.to_string(),
            Failure::TooSlow => TOO_SLOW.to_string(),
            Failure::Status(status) => format!("doji did not answer ({status})."),
        })
    }
}

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

fn post(port: u16, token: &str, session: &str, body: &str, wait: Duration) -> Posted {
    let address = SocketAddr::from((Ipv4Addr::LOCALHOST, port));
    let Ok(mut stream) = TcpStream::connect_timeout(&address, CONNECT_WAIT) else {
        return Posted::NoConnection;
    };
    let request = format!(
        "POST {} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nAuthorization: Bearer {token}\r\n{}: {session}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        mcp::PATH,
        SESSION_HEADER,
        body.len()
    );
    let mut bytes = Vec::new();
    let sent = stream
        .set_read_timeout(Some(wait + Duration::from_secs(30)))
        .and_then(|()| stream.set_write_timeout(Some(CONNECT_WAIT)))
        .and_then(|()| stream.write_all(request.as_bytes()))
        .and_then(|()| stream.read_to_end(&mut bytes));
    if sent.is_err() {
        return Posted::Lost;
    }
    let text = String::from_utf8_lossy(&bytes);
    let (head, body) = text.split_once("\r\n\r\n").unwrap_or((&text, ""));
    let status = head
        .lines()
        .next()
        .and_then(|line| line.split_whitespace().nth(1))
        .and_then(|code| code.parse::<u16>().ok());
    match status {
        Some(status) => Posted::Answer(status, body.to_string()),
        None => Posted::Lost,
    }
}

// The error to answer a line with, when it is a request: a notification is not answered, not even with an error.
fn error_for(line: &str, message: &str) -> Option<String> {
    let id = serde_json::from_str::<Value>(line)
        .ok()?
        .get("id")
        .filter(|id| !id.is_null())?
        .clone();
    Some(serde_json::json!({ "jsonrpc": "2.0", "id": id, "error": { "code": JSON_RPC_ERROR, "message": message } }).to_string())
}

fn answer_to(bridge: &Bridge, line: &str) -> Option<String> {
    match bridge.send(line) {
        Ok(answer) => answer.filter(|text| !text.trim().is_empty()),
        Err(message) => {
            eprintln!("doji: {message}");
            error_for(line, &message)
        }
    }
}

// Reads a message for each line, and answers each in a thread of its own, so that a slow scan blocks no other call.
pub fn serve<R: BufRead, W: Write + Send + 'static>(
    input: R,
    output: &Arc<Mutex<W>>,
    bridge: &Arc<Bridge>,
) {
    let mut running: Vec<JoinHandle<()>> = Vec::new();
    for line in input.lines() {
        let Ok(line) = line else { break };
        if line.trim().is_empty() {
            continue;
        }
        let (bridge, output) = (Arc::clone(bridge), Arc::clone(output));
        running.retain(|work| !work.is_finished());
        running.push(thread::spawn(move || {
            if let Some(answer) = answer_to(&bridge, &line) {
                let mut out = lock(&output);
                let _ = out.write_all(format!("{answer}\n").as_bytes());
                let _ = out.flush();
            }
        }));
    }
    for work in running {
        let _ = work.join();
    }
}

fn start_the_app() -> io::Result<()> {
    let program = login::own_program(std::env::var("APPIMAGE").ok(), std::env::current_exe()?);
    let mut command = Command::new(program);
    command
        .arg(login::HIDDEN_FLAG)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    // Apart from the AI app, which must not close doji with its own group of processes.
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const DETACHED_PROCESS: u32 = 0x0000_0008;
        const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
        command.creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP);
    }
    command.spawn().map(|_| ())
}

// The whole program of `doji --mcp`. It gives back the code to exit with.
pub fn run() -> i32 {
    let folder = match data_folder(std::env::consts::OS, std::env::home_dir(), |name| {
        std::env::var(name).ok()
    }) {
        Ok(folder) => folder,
        Err(message) => {
            eprintln!("doji: {message}");
            return 1;
        }
    };
    let waits = Waits {
        start: START_WAIT,
        gap: START_GAP,
        answer: ANSWER_WAIT,
    };
    let bridge = Arc::new(Bridge::new(folder, Box::new(start_the_app), waits));
    let output = Arc::new(Mutex::new(io::stdout()));
    serve(io::stdin().lock(), &output, &bridge);
    0
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::data;
    use crate::google::locked;
    use crate::mcp::Door as AppDoor;
    use std::io::Cursor;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::mpsc;

    const LONG: Duration = Duration::from_secs(30);

    type Heard = Arc<Mutex<Vec<(String, String)>>>;

    // The app, as far as the bridge sees it: a door whose requests this answers at once, with the id it was given.
    fn app_answering(
        reply: impl Fn(&str) -> Option<String> + Send + Sync + 'static,
    ) -> (Arc<AppDoor>, Heard) {
        let heard = Arc::new(Mutex::new(Vec::new()));
        let (send, receive) = mpsc::channel::<(u64, String, String)>();
        let send = Mutex::new(send);
        let door = AppDoor::start(
            move |id, session, message| {
                let _ = locked(&send).send((id, session, message));
            },
            LONG,
            LONG,
        )
        .unwrap();
        let log = Arc::clone(&heard);
        let door = Arc::new(door);
        let answering = Arc::clone(&door);
        thread::spawn(move || {
            for (id, session, message) in receive {
                locked(&log).push((session, message.clone()));
                answering.take(id);
                answering.answer(id, reply(&message));
            }
        });
        (door, heard)
    }

    fn write_door(folder: &Path, door: &AppDoor) {
        let text =
            serde_json::json!({ "port": door.port(), "token": door.token(), "pid": 1 }).to_string();
        data::write_file(folder, FILE, text.as_bytes(), true, None).unwrap();
    }

    fn quick() -> Waits {
        Waits {
            start: Duration::from_secs(5),
            gap: LONG,
            answer: LONG,
        }
    }

    fn never_started() -> Starter {
        Box::new(|| Err(io::Error::other("nothing to start")))
    }

    fn bridge_in(folder: &Path, start: Starter, waits: Waits) -> Arc<Bridge> {
        Arc::new(Bridge::new(folder.to_path_buf(), start, waits))
    }

    #[derive(Clone)]
    struct Out(Arc<Mutex<Vec<u8>>>);

    impl Write for Out {
        fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
            locked(&self.0).extend_from_slice(bytes);
            Ok(bytes.len())
        }
        fn flush(&mut self) -> io::Result<()> {
            Ok(())
        }
    }

    fn serving(bridge: &Arc<Bridge>, lines: &str) -> Vec<String> {
        let out = Out(Arc::new(Mutex::new(Vec::new())));
        let output = Arc::new(Mutex::new(out.clone()));
        serve(Cursor::new(lines.to_string()), &output, bridge);
        let text = String::from_utf8(locked(&out.0).clone()).unwrap();
        text.lines().map(str::to_string).collect()
    }

    const PING: &str = r#"{"jsonrpc":"2.0","id":7,"method":"ping"}"#;
    const NOTIFICATION: &str = r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#;

    #[test]
    fn should_pass_each_line_to_the_door_with_the_token_and_the_session_and_write_its_answer_on_a_line()
     {
        let folder = tempfile::tempdir().unwrap();
        let (door, heard) =
            app_answering(|_| Some(r#"{"jsonrpc":"2.0","id":7,"result":{}}"#.to_string()));
        write_door(folder.path(), &door);
        let bridge = bridge_in(folder.path(), never_started(), quick());
        let lines = serving(&bridge, &format!("{PING}\n\n{PING}\n"));
        assert_eq!(lines, vec![r#"{"jsonrpc":"2.0","id":7,"result":{}}"#; 2]);
        let heard = locked(&heard);
        assert_eq!(heard.len(), 2);
        assert_eq!(heard[0].1, PING);
        assert_eq!(heard[0].0, bridge.session);
        assert_eq!(heard[1].0, bridge.session);
        door.stop();
    }

    #[test]
    fn should_write_nothing_for_a_notification() {
        let folder = tempfile::tempdir().unwrap();
        let (door, heard) = app_answering(|_| None);
        write_door(folder.path(), &door);
        let bridge = bridge_in(folder.path(), never_started(), quick());
        assert!(serving(&bridge, &format!("{NOTIFICATION}\n")).is_empty());
        assert_eq!(locked(&heard).len(), 1);
        door.stop();
    }

    #[test]
    fn should_open_doji_when_nobody_answers_and_try_again_once_it_is_listening() {
        let folder = tempfile::tempdir().unwrap();
        let (door, heard) =
            app_answering(|_| Some(r#"{"jsonrpc":"2.0","id":7,"result":{}}"#.to_string()));
        let root = folder.path().to_path_buf();
        let (port, token) = (door.port(), door.token().to_string());
        let starts = Arc::new(AtomicUsize::new(0));
        let counting = Arc::clone(&starts);
        let start: Starter = Box::new(move || {
            counting.fetch_add(1, Ordering::SeqCst);
            let text = serde_json::json!({ "port": port, "token": token, "pid": 1 }).to_string();
            data::write_file(&root, FILE, text.as_bytes(), true, None)
                .map_err(|error| io::Error::other(error.message().to_string()))
        });
        let bridge = bridge_in(folder.path(), start, quick());
        let lines = serving(&bridge, &format!("{PING}\n"));
        assert_eq!(lines, vec![r#"{"jsonrpc":"2.0","id":7,"result":{}}"#]);
        assert_eq!(starts.load(Ordering::SeqCst), 1);
        assert_eq!(locked(&heard).len(), 1);
        door.stop();
    }

    #[test]
    fn should_open_doji_again_when_the_file_is_old() {
        let folder = tempfile::tempdir().unwrap();
        let (old, _) = app_answering(|_| None);
        write_door(folder.path(), &old);
        let (door, _) =
            app_answering(|_| Some(r#"{"jsonrpc":"2.0","id":7,"result":{}}"#.to_string()));
        let root = folder.path().to_path_buf();
        let (port, token) = (door.port(), door.token().to_string());
        let start: Starter = Box::new(move || {
            let text = serde_json::json!({ "port": port, "token": token, "pid": 1 }).to_string();
            data::write_file(&root, FILE, text.as_bytes(), true, None)
                .map_err(|error| io::Error::other(error.message().to_string()))
        });
        let bridge = bridge_in(folder.path(), start, quick());
        old.stop();
        thread::sleep(Duration::from_millis(300));
        assert_eq!(serving(&bridge, &format!("{PING}\n")).len(), 1);
        door.stop();
    }

    #[test]
    fn should_answer_an_error_with_the_same_id_when_doji_cannot_be_opened_and_nothing_when_it_is_a_notification()
     {
        let folder = tempfile::tempdir().unwrap();
        let bridge = bridge_in(folder.path(), never_started(), quick());
        let lines = serving(&bridge, &format!("{PING}\n{NOTIFICATION}\n"));
        assert_eq!(lines.len(), 1);
        let error: Value = serde_json::from_str(&lines[0]).unwrap();
        assert_eq!(error["id"], 7);
        assert_eq!(error["error"]["code"], JSON_RPC_ERROR);
        assert_eq!(error["error"]["message"], NOT_OPENED);
    }

    #[test]
    fn should_tell_the_ai_that_the_window_is_asleep() {
        let folder = tempfile::tempdir().unwrap();
        let door = AppDoor::start(|_, _, _| {}, Duration::from_millis(200), LONG).unwrap();
        write_door(folder.path(), &door);
        let bridge = bridge_in(folder.path(), never_started(), quick());
        let lines = serving(&bridge, &format!("{PING}\n"));
        let error: Value = serde_json::from_str(&lines[0]).unwrap();
        assert_eq!(error["id"], 7);
        assert_eq!(error["error"]["message"], ASLEEP);
        door.stop();
    }

    #[test]
    fn should_tell_the_ai_that_doji_took_too_long() {
        let folder = tempfile::tempdir().unwrap();
        let (taking, receive) = mpsc::channel::<u64>();
        let taking = Mutex::new(taking);
        let door = Arc::new(
            AppDoor::start(
                move |id, _, _| {
                    let _ = locked(&taking).send(id);
                },
                LONG,
                Duration::from_millis(200),
            )
            .unwrap(),
        );
        let taker = Arc::clone(&door);
        thread::spawn(move || {
            for id in receive {
                taker.take(id);
            }
        });
        write_door(folder.path(), &door);
        let bridge = bridge_in(folder.path(), never_started(), quick());
        let lines = serving(&bridge, &format!("{PING}\n"));
        let error: Value = serde_json::from_str(&lines[0]).unwrap();
        assert_eq!(error["error"]["message"], TOO_SLOW);
        door.stop();
    }

    #[test]
    fn should_not_send_a_line_again_when_doji_closes_without_answering() {
        let folder = tempfile::tempdir().unwrap();
        let listener = std::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let text = serde_json::json!({ "port": port, "token": "t", "pid": 1 }).to_string();
        data::write_file(folder.path(), FILE, text.as_bytes(), true, None).unwrap();
        let received = Arc::new(AtomicUsize::new(0));
        let counting = Arc::clone(&received);
        thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let mut stream = stream;
                let mut chunk = [0u8; 4096];
                let _ = stream.read(&mut chunk);
                counting.fetch_add(1, Ordering::SeqCst);
            }
        });
        let starts = Arc::new(AtomicUsize::new(0));
        let counting = Arc::clone(&starts);
        let start: Starter = Box::new(move || {
            counting.fetch_add(1, Ordering::SeqCst);
            Ok(())
        });
        let bridge = bridge_in(folder.path(), start, quick());
        let lines = serving(&bridge, &format!("{PING}\n"));
        let error: Value = serde_json::from_str(&lines[0]).unwrap();
        assert_eq!(error["id"], 7);
        assert_eq!(error["error"]["message"], LOST);
        assert_eq!(starts.load(Ordering::SeqCst), 0);
        assert_eq!(received.load(Ordering::SeqCst), 1);
    }

    #[test]
    fn should_not_start_doji_twice_in_a_row() {
        let folder = tempfile::tempdir().unwrap();
        let starts = Arc::new(AtomicUsize::new(0));
        let counting = Arc::clone(&starts);
        let start: Starter = Box::new(move || {
            counting.fetch_add(1, Ordering::SeqCst);
            Ok(())
        });
        let bridge = bridge_in(
            folder.path(),
            start,
            Waits {
                start: Duration::from_millis(200),
                gap: LONG,
                answer: LONG,
            },
        );
        assert_eq!(serving(&bridge, &format!("{PING}\n{PING}\n")).len(), 2);
        assert_eq!(serving(&bridge, &format!("{PING}\n")).len(), 1);
        assert_eq!(starts.load(Ordering::SeqCst), 1);
    }

    #[test]
    fn should_find_the_data_folder_of_each_system() {
        #[derive(serde::Deserialize)]
        struct Case {
            system: String,
            home: String,
            env: std::collections::HashMap<String, String>,
            folder: String,
        }
        let cases: Vec<Case> =
            serde_json::from_str(include_str!("../../dataFolderCases.json")).unwrap();
        assert!(cases.len() >= 7);
        for case in cases {
            let found = data_folder(&case.system, Some(PathBuf::from(&case.home)), |name| {
                case.env.get(name).cloned()
            });
            assert_eq!(
                found,
                Ok(PathBuf::from(&case.folder)),
                "{} {}",
                case.system,
                case.home
            );
        }
    }

    #[test]
    fn should_refuse_a_home_that_is_not_a_full_path() {
        let none = |_: &str| None;
        assert!(data_folder("macos", Some(PathBuf::from("ana")), none).is_err());
        assert!(data_folder("windows", Some(PathBuf::from("/home/ana")), none).is_err());
        assert!(data_folder("linux", None, none).is_err());
        assert!(data_folder("freebsd", Some(PathBuf::from("/home/ana")), none).is_err());
    }

    #[test]
    fn should_use_doji_data_dir_only_when_it_is_a_full_path() {
        let home = Some(PathBuf::from("/Users/ana"));
        let with = |value: &'static str| {
            move |name: &str| (name == "DOJI_DATA_DIR").then(|| value.to_string())
        };
        assert_eq!(
            data_folder("macos", home.clone(), with("/tmp/doji-prueba")),
            Ok(PathBuf::from("/tmp/doji-prueba"))
        );
        assert!(data_folder("macos", home.clone(), with("relative/folder")).is_err());
        assert_eq!(
            data_folder("macos", home, with("")),
            Ok(PathBuf::from("/Users/ana/Library/Application Support/doji"))
        );
    }

    #[test]
    fn should_answer_an_error_only_to_what_has_an_id() {
        assert!(error_for(NOTIFICATION, "x").is_none());
        assert!(error_for("not json", "x").is_none());
        assert!(error_for(r#"{"id":null,"method":"a"}"#, "x").is_none());
        let error: Value =
            serde_json::from_str(&error_for(r#"{"id":"abc","method":"a"}"#, "no").unwrap())
                .unwrap();
        assert_eq!(error["id"], "abc");
        assert_eq!(error["error"]["message"], "no");
    }
}
