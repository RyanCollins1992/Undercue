//! Keeps every window on Undercue's own pages, and opens the teleprompter.
//!
//! The content policy in tauri.conf.json stops ordinary requests, but not a page
//! moving to a web address, or WebRTC. Refusing the move here is not enough
//! either: WebView2 sends the request before it asks. So `additionalBrowserArgs`
//! in tauri.conf.json cuts WebView2 off, from this computer's own servers too:
//! no address can be looked up, WebRTC may not send directly, and anything else goes
//! to a proxy that isn't there. Undercue's own pages don't use the network. The first two settings
//! are the window library's defaults, which setting this replaces.
//!
//! Pages can't create windows, because they could leave those settings out.

use tauri::plugin::{Builder, TauriPlugin};
use tauri::{AppHandle, Runtime, Url, WebviewUrl, WebviewWindowBuilder};

use crate::storage::valid_id;

/// Refuses to move any window to an address that isn't one of Undercue's pages.
pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("own-pages-only").on_navigation(|_, url| is_own_page(url, tauri::is_dev())).build()
}

/// Opens the teleprompter window, as set out in tauri.conf.json. It must be async:
/// on Windows, creating a window from a synchronous command locks up.
#[tauri::command]
pub async fn open_prompter(app: AppHandle, id: String, meeting: bool) -> Result<(), String> {
    let mut window = app.config().app.windows.iter().find(|w| w.label == "prompter").cloned().ok_or("The teleprompter window is not set up")?;
    window.url = WebviewUrl::App(prompter_page(&id, meeting)?.into());
    WebviewWindowBuilder::from_config(&app, &window).and_then(|w| w.build()).map(|_| ()).map_err(|e| e.to_string())
}

fn prompter_page(id: &str, meeting: bool) -> Result<String, String> {
    valid_id(id)?;
    Ok(format!("prompter.html?demo={id}{}", if meeting { "&meeting=1" } else { "" }))
}

/// Undercue's pages are at `http://tauri.localhost` on Windows and
/// `tauri://localhost` elsewhere. While developing they come from Vite.
fn is_own_page(url: &Url, dev: bool) -> bool {
    match (url.scheme(), url.host_str(), url.port()) {
        ("http", Some("tauri.localhost"), None) => cfg!(windows),
        ("tauri", Some("localhost"), None) => cfg!(not(windows)),
        ("http", Some("localhost"), Some(1420)) => dev,
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::{is_own_page, prompter_page};

    fn own(url: &str, dev: bool) -> bool { is_own_page(&url.parse().unwrap(), dev) }

    #[test]
    fn windows_stay_on_undercues_own_pages() {
        let home = if cfg!(windows) { "http://tauri.localhost" } else { "tauri://localhost" };
        for page in ["/", "/index.html", "/prompter.html?demo=a&meeting=1"] {
            assert!(own(&format!("{home}{page}"), false), "{page}");
        }
    }

    #[test]
    fn the_teleprompter_opens_only_on_a_script() {
        assert_eq!(prompter_page("a-1", false).unwrap(), "prompter.html?demo=a-1");
        assert_eq!(prompter_page("a-1", true).unwrap(), "prompter.html?demo=a-1&meeting=1");
        for id in ["", "a&b", "../x", "a#b", "https://example.com"] {
            assert!(prompter_page(id, false).is_err(), "{id}");
        }
    }

    #[test]
    fn every_other_address_is_refused() {
        for url in [
            "https://example.com/?script=secret", "http://example.com", "http://127.0.0.1:11434/", "http://localhost/",
            "https://tauri.localhost/", "http://tauri.localhost:8080/", "http://tauri.localhost.example.com/",
            "http://example.com/tauri.localhost", "http://tauri.localhost@example.com/", "http://x.tauri.localhost/",
            "file:///C:/Users/", "data:text/html,x", "about:blank", "ms-settings:privacy", "mailto:a@example.com",
        ] {
            assert!(!own(url, false), "{url}");
        }
    }

    #[test]
    fn the_development_server_is_allowed_only_while_developing() {
        assert!(own("http://localhost:1420/index.html", true));
        assert!(!own("http://localhost:1420/index.html", false));
        assert!(!own("http://localhost:1421/", true));
    }
}
