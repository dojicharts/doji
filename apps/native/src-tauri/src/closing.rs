use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::Duration;

use tauri::{AppHandle, Emitter, Manager, State};

// The most a quit waits for the page to save: a stuck page must not keep the app open.
const GRACE: Duration = Duration::from_secs(5);

#[derive(Default)]
pub struct Closing {
    asked: AtomicBool,
    ready: AtomicBool,
}

// Asks the page to save what is pending and to say when it is done. The red button, Cmd+W and the Quit item all come here.
pub fn begin(app: &AppHandle) {
    let closing = app.state::<Closing>();
    if closing.asked.swap(true, Ordering::SeqCst) {
        return;
    }
    if !closing.ready.load(Ordering::SeqCst) {
        println!("doji closed before the page was ready");
        app.exit(0);
        return;
    }
    if app.emit_to("main", "doji:closing", ()).is_err() {
        app.exit(0);
        return;
    }
    let handle = app.clone();
    thread::spawn(move || {
        thread::sleep(GRACE);
        println!("doji closed without waiting for the page");
        handle.exit(0);
    });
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
    app.exit(0);
}

#[cfg(test)]
mod tests {
    use super::*;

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
