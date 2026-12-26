use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::Duration;

use tauri::{AppHandle, Emitter, Manager, State};

use crate::updates;

// The most a quit waits for the page to save: a stuck page must not keep the app open.
const GRACE: Duration = Duration::from_secs(5);

#[derive(Default)]
pub struct Closing {
    asked: AtomicBool,
    ready: AtomicBool,
    left: AtomicBool,
    restart: AtomicBool,
}

impl Closing {
    // Only the first request counts, and it says whether doji opens again after leaving.
    fn ask(&self, restart: bool) -> bool {
        if self.asked.swap(true, Ordering::SeqCst) {
            return false;
        }
        self.restart.store(restart, Ordering::SeqCst);
        true
    }

    fn restarts(&self) -> bool {
        self.restart.load(Ordering::SeqCst)
    }
}

pub fn begin(app: &AppHandle) {
    close(app, false);
}

pub fn restart(app: &AppHandle) {
    close(app, true);
}

fn close(app: &AppHandle, restart: bool) {
    let closing = app.state::<Closing>();
    if !closing.ask(restart) {
        return;
    }
    if !closing.ready.load(Ordering::SeqCst) {
        println!("doji closed before the page was ready");
        leave(app);
        return;
    }
    if app.emit_to("main", "doji:closing", ()).is_err() {
        leave(app);
        return;
    }
    let handle = app.clone();
    thread::spawn(move || {
        thread::sleep(GRACE);
        if leaving(&handle) {
            return;
        }
        println!("doji closed without waiting for the page");
        leave(&handle);
    });
}

fn first_leave(left: &AtomicBool) -> bool {
    !left.swap(true, Ordering::SeqCst)
}

pub fn leaving(app: &AppHandle) -> bool {
    app.state::<Closing>().left.load(Ordering::SeqCst)
}

pub fn leave(app: &AppHandle) {
    if !first_leave(&app.state::<Closing>().left) {
        return;
    }
    crate::mcp::close(app);
    let restart = app.state::<Closing>().restarts();
    if !app.state::<updates::Updates>().has_ready() {
        finish(app, restart);
        return;
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.hide();
    }
    let handle = app.clone();
    thread::spawn(move || {
        updates::install_ready(&handle, restart);
        finish(&handle, restart);
    });
}

// A restart goes through the usual exit, which lets go of the single instance lock before the new copy starts.
fn finish(app: &AppHandle, restart: bool) {
    if restart {
        app.request_restart();
    } else {
        app.exit(0);
    }
}

fn ready_line(lists: Option<usize>, problem: Option<&str>) -> String {
    match (problem, lists) {
        (Some(problem), _) => format!("doji ready: settings unreadable ({problem})"),
        (None, Some(lists)) => format!("doji ready: settings with {lists} lists"),
        (None, None) => "doji ready: settings unreadable (unknown)".to_string(),
    }
}

#[tauri::command]
pub fn page_ready(lists: Option<usize>, problem: Option<String>, closing: State<'_, Closing>) {
    closing.ready.store(true, Ordering::SeqCst);
    println!("{}", ready_line(lists, problem.as_deref()));
}

#[tauri::command]
pub fn close_now(app: AppHandle) {
    println!("doji closed after saving");
    leave(&app);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn should_leave_only_once() {
        let left = AtomicBool::new(false);
        assert!(first_leave(&left));
        assert!(!first_leave(&left));
    }

    #[test]
    fn should_take_only_the_first_request_to_close() {
        let restart = Closing::default();
        assert!(restart.ask(true));
        assert!(!restart.ask(false));
        assert!(restart.restarts());

        let quit = Closing::default();
        assert!(quit.ask(false));
        assert!(!quit.ask(true));
        assert!(!quit.restarts());
    }

    #[test]
    fn should_say_how_many_lists_the_page_read() {
        assert_eq!(
            ready_line(Some(3), None),
            "doji ready: settings with 3 lists"
        );
    }

    #[test]
    fn should_say_why_the_settings_cannot_be_read() {
        assert_eq!(
            ready_line(None, Some("unreadable_state")),
            "doji ready: settings unreadable (unreadable_state)"
        );
        assert_eq!(
            ready_line(Some(3), Some("boom")),
            "doji ready: settings unreadable (boom)"
        );
        assert_eq!(
            ready_line(None, None),
            "doji ready: settings unreadable (unknown)"
        );
    }
}
