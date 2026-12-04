use tauri::Url;

const OUTSIDE: [&str; 3] = ["http", "https", "mailto"];

// The pages of the app itself: tauri:// on macOS and Linux, http://tauri.localhost on Windows, and the Vite server of
// `tauri dev`.
pub fn stays(url: &Url) -> bool {
    match url.scheme() {
        "tauri" => true,
        "about" => url.as_str() == "about:blank",
        "http" | "https" if url.host_str() == Some("tauri.localhost") => true,
        "http" => cfg!(dev) && url.host_str() == Some("127.0.0.1") && url.port() == Some(1430),
        _ => false,
    }
}

pub fn open_outside(url: &Url) {
    if crate::test_hooks_on() {
        println!("opened outside: {url}");
        return;
    }
    if OUTSIDE.contains(&url.scheme()) {
        let _ = tauri_plugin_opener::open_url(url.as_str(), None::<&str>);
    }
}

// What the window may navigate to. Anything else stays where it was and, if it is a link, opens in the browser.
pub fn allow(url: &Url) -> bool {
    if stays(url) {
        return true;
    }
    open_outside(url);
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    fn url(text: &str) -> Url {
        Url::parse(text).unwrap()
    }

    #[test]
    fn should_stay_on_the_pages_of_the_app() {
        assert!(stays(&url("tauri://localhost/")));
        assert!(stays(&url("tauri://localhost/index.html")));
        assert!(stays(&url("http://tauri.localhost/")));
        assert!(stays(&url("https://tauri.localhost/assets/index.js")));
        assert!(stays(&url("about:blank")));
    }

    #[test]
    fn should_not_stay_on_any_other_page() {
        assert!(!stays(&url("https://example.com/")));
        assert!(!stays(&url("http://example.com/tauri.localhost")));
        assert!(!stays(&url("https://tauri.localhost.example.com/")));
        assert!(!stays(&url("blob:tauri://localhost/1234")));
        assert!(!stays(&url("file:///etc/passwd")));
        assert!(!stays(&url("about:srcdoc")));
    }

    #[test]
    fn should_reach_the_vite_server_only_when_developing() {
        assert_eq!(stays(&url("http://127.0.0.1:1430/")), cfg!(dev));
        assert!(!stays(&url("http://127.0.0.1:1431/")));
    }
}
