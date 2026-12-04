use std::collections::HashMap;
use std::io::{self, Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

use crate::data::FileError;
use crate::window;

const CALLBACK_PATH: &str = "/oauth/google";
const DONE_PATH: &str = "/oauth/google/done";

const RETURN_EVENT: &str = "doji:google-return";
const RETURN_EVENT_WINDOW: &str = "main";
const RESULTS: [&str; 5] = ["ok", "denied", "expired", "offline", "unavailable"];

const SIGN_IN_LIFE: Duration = Duration::from_secs(10 * 60);
const PAGE_WAIT: Duration = Duration::from_secs(60);
const AFTER_ANSWER: Duration = Duration::from_secs(60);
const POLL: Duration = Duration::from_millis(100);
const READ_TIMEOUT: Duration = Duration::from_secs(5);
const MAX_HEAD: usize = 8 * 1024;

const CSP: &str = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

pub(crate) fn locked<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

type Answer = (String, String);

static NEXT_ID: AtomicU64 = AtomicU64::new(0);

struct Shared {
    address: SocketAddr,
    stop: AtomicBool,
    finished: AtomicBool,
    life: Duration,
    wait: Duration,
    deadline: Mutex<Instant>,
    waiting: Mutex<HashMap<u64, Sender<Answer>>>,
    pages: Mutex<HashMap<String, String>>,
    on_return: Box<dyn Fn(u64, String) + Send + Sync>,
}

pub struct Listener {
    shared: Arc<Shared>,
}

impl Listener {
    pub fn start(
        on_return: impl Fn(u64, String) + Send + Sync + 'static,
        wait: Duration,
        life: Duration,
    ) -> io::Result<Listener> {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?;
        listener.set_nonblocking(true)?;
        let shared = Arc::new(Shared {
            address: listener.local_addr()?,
            stop: AtomicBool::new(false),
            finished: AtomicBool::new(false),
            life,
            wait,
            deadline: Mutex::new(Instant::now() + life),
            waiting: Mutex::new(HashMap::new()),
            pages: Mutex::new(HashMap::new()),
            on_return: Box::new(on_return),
        });
        println!("google: listening on {}", shared.address);
        let accepting = Arc::clone(&shared);
        thread::spawn(move || accept(&accepting, &listener));
        Ok(Listener { shared })
    }

    #[cfg(test)]
    fn address(&self) -> SocketAddr {
        self.shared.address
    }

    pub fn port(&self) -> u16 {
        self.shared.address.port()
    }

    pub fn is_open(&self) -> bool {
        !self.shared.stop.load(Ordering::SeqCst)
            && !self.shared.finished.load(Ordering::SeqCst)
            && Instant::now() < *locked(&self.shared.deadline)
    }

    pub fn extend(&self) {
        *locked(&self.shared.deadline) = Instant::now() + self.shared.life;
    }

    pub fn answer(&self, id: u64, result: String, page: String) -> bool {
        match locked(&self.shared.waiting).remove(&id) {
            Some(waiting) => waiting.send((result, page)).is_ok(),
            None => false,
        }
    }

    pub fn stop(&self) {
        self.shared.stop.store(true, Ordering::SeqCst);
    }
}

fn accept(shared: &Arc<Shared>, listener: &TcpListener) {
    while !shared.stop.load(Ordering::SeqCst) && Instant::now() < *locked(&shared.deadline) {
        match listener.accept() {
            Ok((stream, _)) => {
                let shared = Arc::clone(shared);
                thread::spawn(move || handle(&shared, stream));
            }
            Err(_) => thread::sleep(POLL),
        }
    }
    shared.stop.store(true, Ordering::SeqCst);
    println!("google: stopped listening");
}

struct Request {
    method: String,
    target: String,
    host: Option<String>,
}

fn read_head(stream: &mut TcpStream) -> Option<String> {
    let mut head = Vec::new();
    let mut chunk = [0u8; 1024];
    while !head.windows(4).any(|end| end == b"\r\n\r\n") {
        if head.len() > MAX_HEAD {
            return None;
        }
        match stream.read(&mut chunk) {
            Ok(0) | Err(_) => return None,
            Ok(read) => head.extend_from_slice(&chunk[..read]),
        }
    }
    Some(String::from_utf8_lossy(&head).into_owned())
}

fn parse_head(head: &str) -> Option<Request> {
    let mut lines = head.split("\r\n");
    let mut first = lines.next()?.split_whitespace();
    let method = first.next()?.to_string();
    let target = first.next()?.to_string();
    let host = lines.find_map(|line| {
        let (name, value) = line.split_once(':')?;
        name.trim()
            .eq_ignore_ascii_case("host")
            .then(|| value.trim().to_string())
    });
    Some(Request {
        method,
        target,
        host,
    })
}

fn is_own_host(host: &Option<String>, port: u16) -> bool {
    matches!(host.as_deref(), Some(host) if host == format!("127.0.0.1:{port}") || host == format!("localhost:{port}"))
}

pub(crate) fn respond(stream: &mut TcpStream, status: &str, headers: &[(&str, &str)], body: &str) {
    let mut text = format!("HTTP/1.1 {status}\r\n");
    for (name, value) in headers {
        text.push_str(&format!("{name}: {value}\r\n"));
    }
    text.push_str("Cache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nX-Content-Type-Options: nosniff\r\n");
    text.push_str(&format!(
        "Content-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    ));
    let _ = stream.write_all(text.as_bytes());
    let _ = stream.flush();
}

fn plain(stream: &mut TcpStream, status: &str, body: &str) {
    respond(
        stream,
        status,
        &[("Content-Type", "text/plain; charset=utf-8")],
        body,
    );
}

fn result_of(query: &str) -> Option<&str> {
    query
        .split('&')
        .find_map(|pair| pair.strip_prefix("result="))
        .filter(|result| RESULTS.contains(result))
}

fn handle(shared: &Shared, mut stream: TcpStream) {
    let _ = stream.set_nonblocking(false);
    let _ = stream.set_read_timeout(Some(READ_TIMEOUT));
    let _ = stream.set_write_timeout(Some(READ_TIMEOUT));
    let Some(request) = read_head(&mut stream).as_deref().and_then(parse_head) else {
        return;
    };
    if !is_own_host(&request.host, shared.address.port()) {
        return plain(&mut stream, "403 Forbidden", "Forbidden");
    }
    if request.method != "GET" {
        return plain(&mut stream, "405 Method Not Allowed", "Method not allowed");
    }
    let (path, query) = request
        .target
        .split_once('?')
        .unwrap_or((request.target.as_str(), ""));
    match path {
        CALLBACK_PATH => come_back(shared, &mut stream, query),
        DONE_PATH => show_result(shared, &mut stream, query),
        _ => plain(&mut stream, "404 Not Found", "Not found"),
    }
}

fn come_back(shared: &Shared, stream: &mut TcpStream, query: &str) {
    let id = NEXT_ID.fetch_add(1, Ordering::SeqCst) + 1;
    let (send, receive) = mpsc::channel();
    locked(&shared.waiting).insert(id, send);
    (shared.on_return)(id, query.to_string());
    let answered = receive.recv_timeout(shared.wait);
    locked(&shared.waiting).remove(&id);
    let Ok((result, page)) = answered else {
        return plain(
            stream,
            "200 OK",
            "doji did not answer. Go back to doji and try again.",
        );
    };
    let result = if RESULTS.contains(&result.as_str()) {
        result
    } else {
        "unavailable".to_string()
    };
    locked(&shared.pages).insert(result.clone(), page);
    if result != "expired" {
        shared.finished.store(true, Ordering::SeqCst);
        *locked(&shared.deadline) = Instant::now() + AFTER_ANSWER;
    }
    println!("google: return answered {result}");
    let location = format!("{DONE_PATH}?result={result}");
    respond(stream, "303 See Other", &[("Location", &location)], "");
}

fn show_result(shared: &Shared, stream: &mut TcpStream, query: &str) {
    let result = result_of(query);
    let page = result.and_then(|result| locked(&shared.pages).get(result).cloned());
    let Some(page) = page else {
        return plain(stream, "404 Not Found", "Not found");
    };
    respond(
        stream,
        "200 OK",
        &[
            ("Content-Type", "text/html; charset=utf-8"),
            ("Content-Security-Policy", CSP),
        ],
        &page,
    );
    if result != Some("expired") && shared.finished.load(Ordering::SeqCst) {
        shared.stop.store(true, Ordering::SeqCst);
    }
}

#[derive(Default)]
pub struct GoogleReturn(Mutex<Option<Listener>>);

#[derive(Clone, Serialize)]
struct Payload {
    id: u64,
    query: String,
}

#[tauri::command]
pub async fn google_return_open(
    app: AppHandle,
    state: State<'_, GoogleReturn>,
) -> Result<u16, FileError> {
    let mut slot = locked(&state.0);
    if let Some(listener) = slot.as_ref().filter(|listener| listener.is_open()) {
        listener.extend();
        return Ok(listener.port());
    }
    if let Some(old) = slot.take() {
        old.stop();
    }
    let listener = Listener::start(
        move |id, query| {
            window::show(&app);
            let _ = app.emit_to(RETURN_EVENT_WINDOW, RETURN_EVENT, Payload { id, query });
        },
        PAGE_WAIT,
        SIGN_IN_LIFE,
    )
    .map_err(|error| FileError::other(format!("doji could not listen for Google: {error}")))?;
    let port = listener.port();
    *slot = Some(listener);
    Ok(port)
}

#[tauri::command]
pub async fn google_return_close(state: State<'_, GoogleReturn>) -> Result<(), FileError> {
    if let Some(listener) = locked(&state.0).take() {
        listener.stop();
    }
    Ok(())
}

#[tauri::command]
pub async fn google_return_answer(
    state: State<'_, GoogleReturn>,
    id: u64,
    result: String,
    page: String,
) -> Result<(), FileError> {
    if let Some(listener) = locked(&state.0).as_ref() {
        listener.answer(id, result, page);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc::Receiver;

    const SHORT: Duration = Duration::from_millis(300);
    const LONG: Duration = Duration::from_secs(30);

    fn listening(wait: Duration, life: Duration) -> (Listener, Receiver<(u64, String)>) {
        let (send, receive) = mpsc::channel();
        let send = Mutex::new(send);
        let listener = Listener::start(
            move |id, query| {
                let _ = locked(&send).send((id, query));
            },
            wait,
            life,
        )
        .unwrap();
        (listener, receive)
    }

    fn get_on(port: u16, host: &str, target: &str) -> io::Result<String> {
        let mut stream = TcpStream::connect((Ipv4Addr::LOCALHOST, port))?;
        stream.set_read_timeout(Some(Duration::from_secs(10)))?;
        stream.write_all(format!("GET {target} HTTP/1.1\r\nHost: {host}\r\n\r\n").as_bytes())?;
        let mut answer = String::new();
        stream.read_to_string(&mut answer)?;
        Ok(answer)
    }

    fn get(port: u16, target: &str) -> String {
        get_on(port, &format!("127.0.0.1:{port}"), target).unwrap()
    }

    fn comes_back(port: u16, target: &str) -> thread::JoinHandle<String> {
        let target = target.to_string();
        thread::spawn(move || get(port, &target))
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

    #[test]
    fn should_listen_only_on_127_0_0_1() {
        let (listener, _) = listening(LONG, LONG);
        assert_eq!(listener.address().ip(), Ipv4Addr::LOCALHOST);
        assert_ne!(listener.port(), 0);
        listener.stop();
    }

    #[test]
    fn should_hand_a_return_to_the_page_and_send_the_browser_to_a_clean_address() {
        let (listener, heard) = listening(LONG, LONG);
        let port = listener.port();
        let browser = comes_back(port, "/oauth/google?code=abc&state=xyz");
        let (id, query) = heard.recv_timeout(Duration::from_secs(5)).unwrap();
        assert_eq!(query, "code=abc&state=xyz");
        assert!(listener.answer(id, "ok".into(), "<p>Signed in</p>".into()));
        let answer = browser.join().unwrap();
        assert!(answer.starts_with("HTTP/1.1 303 See Other\r\n"));
        assert!(answer.contains("Location: /oauth/google/done?result=ok\r\n"));
        assert!(answer.contains("Cache-Control: no-store\r\n"));
        assert!(answer.contains("Referrer-Policy: no-referrer\r\n"));
        assert!(!answer.contains("abc"));
        let page = get(port, "/oauth/google/done?result=ok");
        assert!(page.starts_with("HTTP/1.1 200 OK\r\n"));
        assert!(page.contains("Content-Type: text/html; charset=utf-8\r\n"));
        assert!(page.contains("Content-Security-Policy: default-src 'none'"));
        assert!(page.contains("X-Content-Type-Options: nosniff\r\n"));
        assert!(page.ends_with("<p>Signed in</p>"));
    }

    #[test]
    fn should_keep_listening_after_the_return_of_another_sign_in() {
        let (listener, heard) = listening(LONG, LONG);
        let port = listener.port();
        let browser = comes_back(port, "/oauth/google?code=x&state=other");
        let (id, _) = heard.recv_timeout(Duration::from_secs(5)).unwrap();
        listener.answer(id, "expired".into(), "<p>Expired</p>".into());
        let answer = browser.join().unwrap();
        assert!(answer.contains("Location: /oauth/google/done?result=expired\r\n"));
        assert!(get(port, "/oauth/google/done?result=expired").ends_with("<p>Expired</p>"));
        assert!(listener.is_open());
        let again = comes_back(port, "/oauth/google?code=y&state=right");
        let (id, query) = heard.recv_timeout(Duration::from_secs(5)).unwrap();
        assert_eq!(query, "code=y&state=right");
        listener.answer(id, "ok".into(), "<p>Signed in</p>".into());
        assert!(again.join().unwrap().contains("result=ok"));
        listener.stop();
    }

    #[test]
    fn should_stop_listening_once_the_page_of_a_finished_sign_in_is_served() {
        let (listener, heard) = listening(LONG, LONG);
        let port = listener.port();
        let browser = comes_back(port, "/oauth/google?code=abc&state=xyz");
        let (id, _) = heard.recv_timeout(Duration::from_secs(5)).unwrap();
        listener.answer(id, "denied".into(), "<p>Cancelled</p>".into());
        browser.join().unwrap();
        assert!(TcpStream::connect((Ipv4Addr::LOCALHOST, port)).is_ok());
        assert!(!listener.is_open());
        get(port, "/oauth/google/done?result=denied");
        assert!(is_closed(port));
    }

    #[test]
    fn should_stop_listening_when_its_time_is_up() {
        let (listener, _) = listening(LONG, SHORT);
        let port = listener.port();
        assert!(is_closed(port));
        assert!(!listener.is_open());
    }

    #[test]
    fn should_stop_listening_when_told_to() {
        let (listener, _) = listening(LONG, LONG);
        let port = listener.port();
        listener.stop();
        assert!(is_closed(port));
    }

    #[test]
    fn should_answer_when_the_page_does_not() {
        let (listener, _heard) = listening(SHORT, LONG);
        let port = listener.port();
        let answer = get(port, "/oauth/google?code=abc&state=xyz");
        assert!(answer.starts_with("HTTP/1.1 200 OK\r\n"));
        assert!(answer.contains("doji did not answer"));
        assert!(get(port, "/other").starts_with("HTTP/1.1 404 Not Found\r\n"));
        listener.stop();
    }

    #[test]
    fn should_refuse_another_host() {
        let (listener, _) = listening(LONG, LONG);
        let port = listener.port();
        let answer = get_on(port, "example.com", "/oauth/google?code=a&state=b").unwrap();
        assert!(answer.starts_with("HTTP/1.1 403 Forbidden\r\n"));
        let wrong_port = get_on(port, "127.0.0.1:1", "/oauth/google/done?result=ok").unwrap();
        assert!(wrong_port.starts_with("HTTP/1.1 403 Forbidden\r\n"));
        let by_name = get_on(port, &format!("localhost:{port}"), "/nothing").unwrap();
        assert!(by_name.starts_with("HTTP/1.1 404 Not Found\r\n"));
        listener.stop();
    }

    #[test]
    fn should_refuse_what_is_not_a_get() {
        let (listener, _) = listening(LONG, LONG);
        let port = listener.port();
        let mut stream = TcpStream::connect((Ipv4Addr::LOCALHOST, port)).unwrap();
        stream
            .write_all(
                format!("POST /oauth/google HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n\r\n").as_bytes(),
            )
            .unwrap();
        let mut answer = String::new();
        stream.read_to_string(&mut answer).unwrap();
        assert!(answer.starts_with("HTTP/1.1 405 Method Not Allowed\r\n"));
        listener.stop();
    }

    #[test]
    fn should_answer_not_found_elsewhere() {
        let (listener, _) = listening(LONG, LONG);
        let port = listener.port();
        for target in [
            "/",
            "/api/state",
            "/oauth/google/done",
            "/oauth/google/done?result=ok",
            "/oauth/google/done?result=nonsense",
            "/oauth/google/other",
        ] {
            assert!(
                get(port, target).starts_with("HTTP/1.1 404 Not Found\r\n"),
                "{target}"
            );
        }
        listener.stop();
    }

    #[test]
    fn should_count_an_unknown_result_as_unavailable() {
        let (listener, heard) = listening(LONG, LONG);
        let port = listener.port();
        let browser = comes_back(port, "/oauth/google?code=abc&state=xyz");
        let (id, _) = heard.recv_timeout(Duration::from_secs(5)).unwrap();
        listener.answer(id, "<script>".into(), "<p>Wrong</p>".into());
        assert!(browser.join().unwrap().contains("result=unavailable"));
        listener.stop();
    }

    #[test]
    fn should_not_repeat_the_id_of_a_return_in_the_next_listener() {
        let (first, heard_first) = listening(LONG, LONG);
        let (second, heard_second) = listening(LONG, LONG);
        let on_first = comes_back(first.port(), "/oauth/google?code=a&state=a");
        let on_second = comes_back(second.port(), "/oauth/google?code=b&state=b");
        let (id_first, _) = heard_first.recv_timeout(Duration::from_secs(5)).unwrap();
        let (id_second, _) = heard_second.recv_timeout(Duration::from_secs(5)).unwrap();
        assert_ne!(id_first, id_second);
        assert!(!first.answer(id_second, "ok".into(), "<p>Other</p>".into()));
        assert!(!second.answer(id_first, "ok".into(), "<p>Other</p>".into()));
        assert!(first.answer(id_first, "denied".into(), "<p>First</p>".into()));
        assert!(second.answer(id_second, "denied".into(), "<p>Second</p>".into()));
        assert!(on_first.join().unwrap().contains("result=denied"));
        assert!(on_second.join().unwrap().contains("result=denied"));
        assert!(get(first.port(), "/oauth/google/done?result=denied").ends_with("<p>First</p>"));
        assert!(get(second.port(), "/oauth/google/done?result=denied").ends_with("<p>Second</p>"));
    }

    #[test]
    fn should_keep_the_same_port_while_listening() {
        let (listener, _) = listening(LONG, SHORT * 3);
        let port = listener.port();
        thread::sleep(SHORT * 2);
        listener.extend();
        thread::sleep(SHORT * 2);
        assert!(listener.is_open());
        assert!(get(port, "/other").starts_with("HTTP/1.1 404 Not Found\r\n"));
        listener.stop();
    }
}
