use std::collections::HashMap;
use std::io::{self, Read};
use std::net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter, State};
use uuid::Uuid;

use crate::data::{self, DataFolder, FileError};
use crate::google::{locked, respond};
use crate::login;

// The door of the AI apps. Each of them runs `doji --mcp`, the bridge, which speaks to this door over HTTP on 127.0.0.1;
// the page is what runs the tools, so the door only hands it the messages and gives back what it answers.
pub const PATH: &str = "/mcp";
pub const EVENT: &str = "doji:mcp";
pub const FILE: &str = "mcp.json";
pub const SESSION_HEADER: &str = "x-doji-session";

// How long the page has to take a request. A window that has been hidden for long may not run any code.
pub const TAKE_WAIT: Duration = Duration::from_secs(15);
// How long a request that was taken may run: a scan of a big list with a slow Yahoo takes minutes.
pub const ANSWER_WAIT: Duration = Duration::from_secs(5 * 60);
const READ_TIMEOUT: Duration = Duration::from_secs(10);
const POLL: Duration = Duration::from_millis(100);
const MAX_BODY: usize = 4 * 1024 * 1024;
const MAX_HEAD: usize = 8 * 1024;

const JSON: (&str, &str) = ("Content-Type", "application/json");

enum Step {
    Taken,
    Answer(Option<String>),
}

struct Waiting {
    taken: bool,
    sender: Sender<Step>,
}

type OnRequest = Box<dyn Fn(u64, String, String) + Send + Sync>;

struct Shared {
    address: SocketAddr,
    token: String,
    stop: AtomicBool,
    take_wait: Duration,
    answer_wait: Duration,
    waiting: Mutex<HashMap<u64, Waiting>>,
    on_request: OnRequest,
}

static NEXT_ID: AtomicU64 = AtomicU64::new(0);

pub struct Door {
    shared: Arc<Shared>,
}

impl Door {
    pub fn start(
        on_request: impl Fn(u64, String, String) + Send + Sync + 'static,
        take_wait: Duration,
        answer_wait: Duration,
    ) -> io::Result<Door> {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?;
        listener.set_nonblocking(true)?;
        let token = format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple());
        let shared = Arc::new(Shared {
            address: listener.local_addr()?,
            token,
            stop: AtomicBool::new(false),
            take_wait,
            answer_wait,
            waiting: Mutex::new(HashMap::new()),
            on_request: Box::new(on_request),
        });
        let accepting = Arc::clone(&shared);
        thread::spawn(move || accept(&accepting, &listener));
        Ok(Door { shared })
    }

    pub fn port(&self) -> u16 {
        self.shared.address.port()
    }

    pub fn token(&self) -> &str {
        &self.shared.token
    }

    // True, and the request is the page's to answer, only when the door still waits for it. One that it gave up on
    // (the page was asleep) is not taken later, so nothing runs that nobody waits for.
    pub fn take(&self, id: u64) -> bool {
        match locked(&self.shared.waiting).get_mut(&id) {
            Some(waiting) if !waiting.taken => {
                waiting.taken = true;
                let _ = waiting.sender.send(Step::Taken);
                true
            }
            _ => false,
        }
    }

    pub fn answer(&self, id: u64, message: Option<String>) -> bool {
        match locked(&self.shared.waiting).remove(&id) {
            Some(waiting) if waiting.taken => waiting.sender.send(Step::Answer(message)).is_ok(),
            _ => false,
        }
    }

    pub fn stop(&self) {
        self.shared.stop.store(true, Ordering::SeqCst);
    }
}

fn accept(shared: &Arc<Shared>, listener: &TcpListener) {
    while !shared.stop.load(Ordering::SeqCst) {
        match listener.accept() {
            Ok((stream, _)) => {
                let shared = Arc::clone(shared);
                thread::spawn(move || handle(&shared, stream));
            }
            Err(_) => thread::sleep(POLL),
        }
    }
}

struct Request {
    method: String,
    target: String,
    headers: Vec<(String, String)>,
    // What came after the head in the same reads.
    rest: Vec<u8>,
}

impl Request {
    fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(key, _)| key.eq_ignore_ascii_case(name))
            .map(|(_, value)| value.as_str())
    }
}

fn read_request(stream: &mut TcpStream) -> Option<Request> {
    let mut bytes = Vec::new();
    let mut chunk = [0u8; 2048];
    let end = loop {
        if let Some(at) = bytes.windows(4).position(|end| end == b"\r\n\r\n") {
            break at;
        }
        if bytes.len() > MAX_HEAD {
            return None;
        }
        match stream.read(&mut chunk) {
            Ok(0) | Err(_) => return None,
            Ok(read) => bytes.extend_from_slice(&chunk[..read]),
        }
    };
    let head = String::from_utf8_lossy(&bytes[..end]).into_owned();
    let mut lines = head.split("\r\n");
    let mut first = lines.next()?.split_whitespace();
    let method = first.next()?.to_string();
    let target = first.next()?.to_string();
    let headers = lines
        .filter_map(|line| line.split_once(':'))
        .map(|(name, value)| (name.trim().to_string(), value.trim().to_string()))
        .collect();
    Some(Request {
        method,
        target,
        headers,
        rest: bytes[end + 4..].to_vec(),
    })
}

fn same_text(left: &str, right: &str) -> bool {
    left.len() == right.len()
        && left
            .bytes()
            .zip(right.bytes())
            .fold(0u8, |different, (a, b)| different | (a ^ b))
            == 0
}

fn is_session(text: &str) -> bool {
    (1..=64).contains(&text.len()) && text.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

fn plain(stream: &mut TcpStream, status: &str, extra: &[(&str, &str)], body: &str) {
    let mut headers = vec![("Content-Type", "text/plain; charset=utf-8")];
    headers.extend_from_slice(extra);
    respond(stream, status, &headers, body);
}

// What a request has to be, before its body is read. The error is the answer to give.
fn refusal(
    request: &Request,
    address: &SocketAddr,
    token: &str,
) -> Option<(&'static str, Vec<(&'static str, &'static str)>)> {
    let own_host = format!("127.0.0.1:{}", address.port());
    if request.header("host") != Some(own_host.as_str()) {
        return Some(("403 Forbidden", vec![]));
    }
    // A browser always says where a request comes from; no AI app does.
    if request.header("origin").is_some() {
        return Some(("403 Forbidden", vec![]));
    }
    if request.target != PATH {
        return Some(("404 Not Found", vec![]));
    }
    if request.method != "POST" {
        return Some(("405 Method Not Allowed", vec![("Allow", "POST")]));
    }
    let bearer = request
        .header("authorization")
        .and_then(|value| value.strip_prefix("Bearer "));
    if !matches!(bearer, Some(given) if same_text(given, token)) {
        return Some(("401 Unauthorized", vec![]));
    }
    let is_json = request
        .header("content-type")
        .is_some_and(|value| value.to_ascii_lowercase().starts_with("application/json"));
    if !is_json {
        return Some(("415 Unsupported Media Type", vec![]));
    }
    if !request.header(SESSION_HEADER).is_some_and(is_session) {
        return Some(("400 Bad Request", vec![]));
    }
    None
}

fn read_body(stream: &mut TcpStream, mut body: Vec<u8>, length: usize) -> Option<Vec<u8>> {
    let mut chunk = [0u8; 8192];
    while body.len() < length {
        match stream.read(&mut chunk) {
            Ok(0) | Err(_) => return None,
            Ok(read) => body.extend_from_slice(&chunk[..read]),
        }
    }
    body.truncate(length);
    Some(body)
}

fn handle(shared: &Shared, mut stream: TcpStream) {
    let _ = stream.set_nonblocking(false);
    let _ = stream.set_read_timeout(Some(READ_TIMEOUT));
    let _ = stream.set_write_timeout(Some(READ_TIMEOUT));
    let Some(request) = read_request(&mut stream) else {
        return;
    };
    if let Some((status, extra)) = refusal(&request, &shared.address, &shared.token) {
        return plain(&mut stream, status, &extra, status);
    }
    let Some(length) = request.header("content-length") else {
        return plain(&mut stream, "411 Length Required", &[], "Length required");
    };
    let Ok(length) = length.parse::<usize>() else {
        return plain(&mut stream, "400 Bad Request", &[], "Bad request");
    };
    if length > MAX_BODY {
        return plain(
            &mut stream,
            "413 Payload Too Large",
            &[],
            "Payload too large",
        );
    }
    let session = request
        .header(SESSION_HEADER)
        .unwrap_or_default()
        .to_string();
    let Some(body) = read_body(&mut stream, request.rest, length) else {
        return plain(&mut stream, "400 Bad Request", &[], "Bad request");
    };
    let Ok(message) = String::from_utf8(body) else {
        return plain(&mut stream, "400 Bad Request", &[], "Bad request");
    };
    carry(shared, &mut stream, session, message);
}

// Waits for the answer of the page to one request, ignoring that it took it.
fn answer_of(receive: &Receiver<Step>, wait: Duration) -> Result<Option<String>, RecvTimeoutError> {
    let until = Instant::now() + wait;
    loop {
        let left = until.saturating_duration_since(Instant::now());
        if let Step::Answer(message) = receive.recv_timeout(left)? {
            return Ok(message);
        }
    }
}

fn carry(shared: &Shared, stream: &mut TcpStream, session: String, message: String) {
    let id = NEXT_ID.fetch_add(1, Ordering::SeqCst) + 1;
    let (sender, receive) = mpsc::channel();
    locked(&shared.waiting).insert(
        id,
        Waiting {
            taken: false,
            sender,
        },
    );
    (shared.on_request)(id, session, message);
    let taken = matches!(receive.recv_timeout(shared.take_wait), Ok(Step::Taken)) || {
        // The page may have taken it just as the time was up: then it is answering and the request counts.
        let mut waiting = locked(&shared.waiting);
        let taken = waiting.get(&id).is_some_and(|waiting| waiting.taken);
        if !taken {
            waiting.remove(&id);
        }
        taken
    };
    if !taken {
        println!(
            "mcp: the page did not take a request in {} s",
            shared.take_wait.as_secs()
        );
        return respond(
            stream,
            "503 Service Unavailable",
            &[JSON],
            r#"{"error":"asleep"}"#,
        );
    }
    match answer_of(&receive, shared.answer_wait) {
        Ok(Some(text)) => respond(stream, "200 OK", &[JSON], &text),
        Ok(None) => respond(stream, "202 Accepted", &[], ""),
        Err(_) => {
            locked(&shared.waiting).remove(&id);
            respond(
                stream,
                "504 Gateway Timeout",
                &[JSON],
                r#"{"error":"timeout"}"#,
            );
        }
    }
}

#[derive(Default)]
pub struct AiDoor(Mutex<Option<(Door, PathBuf)>>);

#[derive(Clone, Serialize)]
struct Payload {
    id: u64,
    session: String,
    message: String,
}

fn description_of(door: &Door) -> String {
    serde_json::json!({ "port": door.port(), "token": door.token(), "pid": std::process::id() })
        .to_string()
}

#[tauri::command]
pub async fn mcp_open(
    app: AppHandle,
    data: State<'_, DataFolder>,
    door: State<'_, AiDoor>,
) -> Result<(), FileError> {
    let mut slot = locked(&door.0);
    if slot.is_some() {
        return Ok(());
    }
    let root = data.root()?;
    let opened = Door::start(
        move |id, session, message| {
            let _ = app.emit_to(
                "main",
                EVENT,
                Payload {
                    id,
                    session,
                    message,
                },
            );
        },
        TAKE_WAIT,
        ANSWER_WAIT,
    )
    .map_err(|error| FileError::other(format!("doji could not listen for AI apps: {error}")))?;
    if let Err(error) = data::write_file(
        &root,
        FILE,
        description_of(&opened).as_bytes(),
        true,
        Some(0o600),
    ) {
        opened.stop();
        return Err(error);
    }
    println!("mcp: listening on 127.0.0.1:{}", opened.port());
    *slot = Some((opened, root));
    Ok(())
}

#[tauri::command]
pub async fn mcp_take(id: u64, door: State<'_, AiDoor>) -> Result<bool, FileError> {
    Ok(locked(&door.0)
        .as_ref()
        .is_some_and(|(door, _)| door.take(id)))
}

#[tauri::command]
pub async fn mcp_answer(
    id: u64,
    message: Option<String>,
    door: State<'_, AiDoor>,
) -> Result<(), FileError> {
    if let Some((door, _)) = locked(&door.0).as_ref() {
        door.answer(id, message);
    }
    Ok(())
}

#[derive(Debug, PartialEq, Serialize)]
pub struct AiCommand {
    command: String,
    temporary: bool,
}

// macOS runs an app it just downloaded from a copy of its own, in a folder that changes, and a disk image is only there
// while it is mounted: neither is a path to put in the setup of an AI app.
fn is_temporary(program: &Path) -> bool {
    let text = program.to_string_lossy();
    text.contains("/AppTranslocation/") || text.starts_with("/Volumes/")
}

fn ai_command(appimage: Option<String>, exe: PathBuf, on_macos: bool) -> AiCommand {
    let program = login::own_program(appimage, exe);
    AiCommand {
        temporary: on_macos && is_temporary(&program),
        command: program.to_string_lossy().into_owned(),
    }
}

#[tauri::command]
pub fn mcp_command() -> Result<AiCommand, FileError> {
    let exe = std::env::current_exe().map_err(|error| FileError::other(error.to_string()))?;
    Ok(ai_command(
        std::env::var("APPIMAGE").ok(),
        exe,
        cfg!(target_os = "macos"),
    ))
}

fn token_in(root: &Path) -> Option<String> {
    let text = data::read_file(root, FILE).ok()?;
    let found: serde_json::Value = serde_json::from_slice(&text).ok()?;
    found.get("token")?.as_str().map(str::to_string)
}

fn forget(door: &Door, root: &Path) {
    door.stop();
    // Another doji on the same folder may have written its own since.
    if token_in(root).is_some_and(|token| same_text(&token, door.token())) {
        let _ = data::remove_file(root, FILE);
    }
}

// Closes the door and takes its file away, as the app leaves.
pub fn close(app: &AppHandle) {
    use tauri::Manager;
    if let Some((door, root)) = locked(&app.state::<AiDoor>().0).take() {
        forget(&door, &root);
        println!("mcp: stopped");
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    const SHORT: Duration = Duration::from_millis(300);
    const LONG: Duration = Duration::from_secs(30);

    type Heard = Receiver<(u64, String, String)>;

    fn opened(take_wait: Duration, answer_wait: Duration) -> (Door, Heard) {
        let (send, receive) = mpsc::channel();
        let send = Mutex::new(send);
        let door = Door::start(
            move |id, session, message| {
                let _ = locked(&send).send((id, session, message));
            },
            take_wait,
            answer_wait,
        )
        .unwrap();
        (door, receive)
    }

    struct Call<'a> {
        method: &'a str,
        target: &'a str,
        host: Option<String>,
        headers: Vec<(&'a str, String)>,
        length: Option<usize>,
        body: &'a str,
    }

    fn good(door: &Door) -> Call<'static> {
        Call {
            method: "POST",
            target: PATH,
            host: Some(format!("127.0.0.1:{}", door.port())),
            headers: vec![
                ("Authorization", format!("Bearer {}", door.token())),
                ("Content-Type", "application/json".to_string()),
                ("X-Doji-Session", "abc-1".to_string()),
            ],
            length: None,
            body: r#"{"jsonrpc":"2.0","id":1,"method":"ping"}"#,
        }
    }

    fn without(mut call: Call<'static>, name: &str) -> Call<'static> {
        call.headers
            .retain(|(key, _)| !key.eq_ignore_ascii_case(name));
        call
    }

    fn with(mut call: Call<'static>, name: &'static str, value: &str) -> Call<'static> {
        call = without(call, name);
        call.headers.push((name, value.to_string()));
        call
    }

    fn send(door: &Door, call: &Call) -> io::Result<String> {
        let mut stream = TcpStream::connect((Ipv4Addr::LOCALHOST, door.port()))?;
        stream.set_read_timeout(Some(Duration::from_secs(10)))?;
        let mut text = format!("{} {} HTTP/1.1\r\n", call.method, call.target);
        if let Some(host) = &call.host {
            text.push_str(&format!("Host: {host}\r\n"));
        }
        for (name, value) in &call.headers {
            text.push_str(&format!("{name}: {value}\r\n"));
        }
        if let Some(length) = call.length.or(Some(call.body.len())) {
            text.push_str(&format!("Content-Length: {length}\r\n"));
        }
        text.push_str("\r\n");
        text.push_str(call.body);
        stream.write_all(text.as_bytes())?;
        let mut answer = String::new();
        stream.read_to_string(&mut answer)?;
        Ok(answer)
    }

    fn status_of(door: &Door, call: &Call) -> String {
        send(door, call)
            .unwrap()
            .lines()
            .next()
            .unwrap_or_default()
            .to_string()
    }

    fn is_closed(port: u16) -> bool {
        let until = Instant::now() + Duration::from_secs(3);
        while Instant::now() < until {
            if TcpStream::connect((Ipv4Addr::LOCALHOST, port)).is_err() {
                return true;
            }
            thread::sleep(POLL);
        }
        false
    }

    fn asking(door: &Door, call: Call<'static>) -> thread::JoinHandle<String> {
        let (port, host) = (door.port(), call.host.clone());
        let headers = call.headers.clone();
        let (method, target, body) = (call.method, call.target, call.body);
        thread::spawn(move || {
            let mut stream = TcpStream::connect((Ipv4Addr::LOCALHOST, port)).unwrap();
            stream
                .set_read_timeout(Some(Duration::from_secs(10)))
                .unwrap();
            let mut text = format!("{method} {target} HTTP/1.1\r\nHost: {}\r\n", host.unwrap());
            for (name, value) in headers {
                text.push_str(&format!("{name}: {value}\r\n"));
            }
            text.push_str(&format!("Content-Length: {}\r\n\r\n{body}", body.len()));
            stream.write_all(text.as_bytes()).unwrap();
            let mut answer = String::new();
            stream.read_to_string(&mut answer).unwrap();
            answer
        })
    }

    #[test]
    fn should_listen_only_on_127_0_0_1() {
        let (door, _) = opened(LONG, LONG);
        assert_eq!(door.shared.address.ip(), Ipv4Addr::LOCALHOST);
        assert_ne!(door.port(), 0);
        assert_eq!(door.token().len(), 64);
        assert!(door.token().bytes().all(|b| b.is_ascii_hexdigit()));
        door.stop();
        assert!(is_closed(door.port()));
    }

    #[test]
    fn should_refuse_another_host_a_browser_a_wrong_or_missing_token_and_the_rest() {
        let (door, heard) = opened(SHORT, SHORT);
        let wrong_host = Call {
            host: Some("evil.test".to_string()),
            ..good(&door)
        };
        let wrong_port = Call {
            host: Some("127.0.0.1:1".to_string()),
            ..good(&door)
        };
        let no_host = Call {
            host: None,
            ..good(&door)
        };
        let localhost = Call {
            host: Some(format!("localhost:{}", door.port())),
            ..good(&door)
        };
        let cases: Vec<(Call, &str)> = vec![
            (wrong_host, "HTTP/1.1 403 Forbidden"),
            (wrong_port, "HTTP/1.1 403 Forbidden"),
            (no_host, "HTTP/1.1 403 Forbidden"),
            (localhost, "HTTP/1.1 403 Forbidden"),
            (
                with(good(&door), "Origin", "https://example.com"),
                "HTTP/1.1 403 Forbidden",
            ),
            (with(good(&door), "Origin", ""), "HTTP/1.1 403 Forbidden"),
            (
                Call {
                    target: "/other",
                    ..good(&door)
                },
                "HTTP/1.1 404 Not Found",
            ),
            (
                Call {
                    target: "/mcp?x=1",
                    ..good(&door)
                },
                "HTTP/1.1 404 Not Found",
            ),
            (
                Call {
                    method: "GET",
                    ..good(&door)
                },
                "HTTP/1.1 405 Method Not Allowed",
            ),
            (
                Call {
                    method: "PUT",
                    ..good(&door)
                },
                "HTTP/1.1 405 Method Not Allowed",
            ),
            (
                without(good(&door), "Authorization"),
                "HTTP/1.1 401 Unauthorized",
            ),
            (
                with(good(&door), "Authorization", "Bearer nope"),
                "HTTP/1.1 401 Unauthorized",
            ),
            (
                with(good(&door), "Authorization", door.token()),
                "HTTP/1.1 401 Unauthorized",
            ),
            (
                with(good(&door), "Content-Type", "text/plain"),
                "HTTP/1.1 415 Unsupported Media Type",
            ),
            (
                without(good(&door), "Content-Type"),
                "HTTP/1.1 415 Unsupported Media Type",
            ),
            (
                without(good(&door), "X-Doji-Session"),
                "HTTP/1.1 400 Bad Request",
            ),
            (
                with(good(&door), "X-Doji-Session", "a b"),
                "HTTP/1.1 400 Bad Request",
            ),
            (
                with(good(&door), "X-Doji-Session", &"a".repeat(65)),
                "HTTP/1.1 400 Bad Request",
            ),
            (
                Call {
                    length: Some(MAX_BODY + 1),
                    ..good(&door)
                },
                "HTTP/1.1 413 Payload Too Large",
            ),
        ];
        for (call, status) in cases {
            assert_eq!(
                status_of(&door, &call),
                status,
                "{} {} {:?}",
                call.method,
                call.target,
                call.headers
            );
        }
        assert!(heard.try_recv().is_err());
        door.stop();
    }

    #[test]
    fn should_ask_for_the_length_of_the_body() {
        let (door, _) = opened(SHORT, SHORT);
        let mut stream = TcpStream::connect((Ipv4Addr::LOCALHOST, door.port())).unwrap();
        let head = format!(
            "POST /mcp HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nAuthorization: Bearer {}\r\nContent-Type: application/json\r\nX-Doji-Session: a\r\n\r\n",
            door.port(),
            door.token()
        );
        stream.write_all(head.as_bytes()).unwrap();
        let mut answer = String::new();
        stream.read_to_string(&mut answer).unwrap();
        assert!(answer.starts_with("HTTP/1.1 411 Length Required\r\n"));
        door.stop();
    }

    #[test]
    fn should_refuse_a_body_that_is_not_utf8() {
        let (door, heard) = opened(SHORT, SHORT);
        let mut stream = TcpStream::connect((Ipv4Addr::LOCALHOST, door.port())).unwrap();
        let call = good(&door);
        let mut bytes = format!(
            "POST /mcp HTTP/1.1\r\nHost: {}\r\nAuthorization: Bearer {}\r\nContent-Type: application/json\r\nX-Doji-Session: a\r\nContent-Length: 2\r\n\r\n",
            call.host.unwrap(),
            door.token()
        )
        .into_bytes();
        bytes.extend_from_slice(&[0xff, 0xfe]);
        stream.write_all(&bytes).unwrap();
        let mut answer = String::new();
        stream.read_to_string(&mut answer).unwrap();
        assert!(answer.starts_with("HTTP/1.1 400 Bad Request\r\n"));
        assert!(heard.try_recv().is_err());
        door.stop();
    }

    #[test]
    fn should_hand_the_page_the_message_with_its_session_and_give_back_its_answer() {
        let (door, heard) = opened(LONG, LONG);
        let asked = asking(&door, good(&door));
        let (id, session, message) = heard.recv_timeout(Duration::from_secs(5)).unwrap();
        assert_eq!(session, "abc-1");
        assert_eq!(message, r#"{"jsonrpc":"2.0","id":1,"method":"ping"}"#);
        assert!(door.take(id));
        assert!(!door.take(id));
        assert!(door.answer(
            id,
            Some(r#"{"jsonrpc":"2.0","id":1,"result":{}}"#.to_string())
        ));
        let answer = asked.join().unwrap();
        assert!(answer.starts_with("HTTP/1.1 200 OK\r\n"));
        assert!(answer.contains("Content-Type: application/json\r\n"));
        assert!(answer.contains("Cache-Control: no-store\r\n"));
        assert!(answer.ends_with(r#"{"jsonrpc":"2.0","id":1,"result":{}}"#));
        door.stop();
    }

    #[test]
    fn should_answer_202_to_a_notification() {
        let (door, heard) = opened(LONG, LONG);
        let asked = asking(&door, good(&door));
        let (id, _, _) = heard.recv_timeout(Duration::from_secs(5)).unwrap();
        assert!(door.take(id));
        assert!(door.answer(id, None));
        let answer = asked.join().unwrap();
        assert!(answer.starts_with("HTTP/1.1 202 Accepted\r\n"));
        assert!(answer.ends_with("\r\n\r\n"));
        door.stop();
    }

    #[test]
    fn should_say_the_page_is_asleep_when_it_does_not_take_the_request_and_not_let_it_take_it_later()
     {
        let (door, heard) = opened(SHORT, LONG);
        let answer = asking(&door, good(&door)).join().unwrap();
        assert!(answer.starts_with("HTTP/1.1 503 Service Unavailable\r\n"));
        assert!(answer.ends_with(r#"{"error":"asleep"}"#));
        let (id, _, _) = heard.recv_timeout(Duration::from_secs(5)).unwrap();
        assert!(!door.take(id));
        assert!(!door.answer(id, Some("{}".to_string())));
        door.stop();
    }

    #[test]
    fn should_time_out_a_request_that_was_taken_and_never_answered() {
        let (door, heard) = opened(LONG, SHORT);
        let asked = asking(&door, good(&door));
        let (id, _, _) = heard.recv_timeout(Duration::from_secs(5)).unwrap();
        assert!(door.take(id));
        let answer = asked.join().unwrap();
        assert!(answer.starts_with("HTTP/1.1 504 Gateway Timeout\r\n"));
        assert!(answer.ends_with(r#"{"error":"timeout"}"#));
        assert!(!door.answer(id, Some("{}".to_string())));
        door.stop();
    }

    #[test]
    fn should_describe_the_door_with_its_port_token_and_process() {
        let (door, _) = opened(LONG, LONG);
        let written: serde_json::Value = serde_json::from_str(&description_of(&door)).unwrap();
        assert_eq!(written["port"], door.port());
        assert_eq!(written["token"], door.token());
        assert_eq!(written["pid"], std::process::id());
        door.stop();
    }

    #[cfg(unix)]
    #[test]
    fn should_write_mcp_json_for_its_owner_alone() {
        use std::os::unix::fs::PermissionsExt;
        let folder = tempfile::tempdir().unwrap();
        let (door, _) = opened(LONG, LONG);
        data::write_file(
            folder.path(),
            FILE,
            description_of(&door).as_bytes(),
            true,
            Some(0o600),
        )
        .unwrap();
        let file = folder.path().join(FILE);
        assert_eq!(
            std::fs::metadata(&file).unwrap().permissions().mode() & 0o777,
            0o600
        );
        assert_eq!(token_in(folder.path()).as_deref(), Some(door.token()));
        door.stop();
    }

    #[test]
    fn should_remove_only_its_own_mcp_json() {
        let folder = tempfile::tempdir().unwrap();
        let (mine, _) = opened(LONG, LONG);
        let (other, _) = opened(LONG, LONG);
        data::write_file(
            folder.path(),
            FILE,
            description_of(&other).as_bytes(),
            true,
            None,
        )
        .unwrap();
        forget(&mine, folder.path());
        assert!(folder.path().join(FILE).exists());
        assert!(is_closed(mine.port()));
        data::write_file(
            folder.path(),
            FILE,
            description_of(&mine).as_bytes(),
            true,
            None,
        )
        .unwrap();
        forget(&other, folder.path());
        assert!(folder.path().join(FILE).exists());
        forget(&mine, folder.path());
        assert!(!folder.path().join(FILE).exists());
        forget(&mine, folder.path());
    }

    #[test]
    fn should_name_the_appimage_instead_of_the_binary_inside_it() {
        let mount = PathBuf::from("/tmp/.mount_doji/usr/bin/doji");
        let command = ai_command(
            Some("/home/ana/Apps/doji.AppImage".to_string()),
            mount.clone(),
            false,
        );
        assert_eq!(
            command,
            AiCommand {
                command: "/home/ana/Apps/doji.AppImage".to_string(),
                temporary: false
            }
        );
        assert_eq!(
            ai_command(None, mount, false).command,
            "/tmp/.mount_doji/usr/bin/doji"
        );
    }

    #[test]
    fn should_tell_a_copy_that_macos_runs_isolated() {
        let isolated = PathBuf::from(
            "/private/var/folders/x/AppTranslocation/ABC/d/doji.app/Contents/MacOS/doji",
        );
        let mounted = PathBuf::from("/Volumes/doji/doji.app/Contents/MacOS/doji");
        let installed = PathBuf::from("/Applications/doji.app/Contents/MacOS/doji");
        assert!(ai_command(None, isolated.clone(), true).temporary);
        assert!(ai_command(None, mounted, true).temporary);
        assert!(!ai_command(None, installed, true).temporary);
        assert!(!ai_command(None, isolated, false).temporary);
    }
}
