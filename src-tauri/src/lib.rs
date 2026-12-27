//! Undercue — native side.
//!
//! The Rust layer is deliberately small. It only:
//!   * stores and loads demonstrations, source PDFs and preferences in the
//!     per-user application data folder (no other file system access),
//!   * makes the app exit cleanly when the main window is closed, so nothing
//!     keeps running in the background,
//!   * allows only one copy to run: opening it again focuses the running copy
//!     (single-instance plugin; a named mutex and a window message, no network),
//!   * registers the global-shortcut plugin (used only for the hotkeys the
//!     user configures in the app),
//!   * decides web permissions itself: the microphone is allowed only for the
//!     teleprompter window (voice following, which the user switches on there);
//!     camera, location and every other permission are always denied.
//!
//!   * provides the presenter's safety controls (safety.rs): the panic
//!     hide/show hotkey and click-through, registered natively so they work
//!     even when the teleprompter page is busy or unfocused,
//!   * applies and re-checks screen-capture protection (capture.rs),
//!   * shows a tray icon as a fallback for the safety controls (tray.rs).
//!
//! The only network code is the optional AI assistant's connection to a model
//! on this computer (ai.rs: loopback addresses only, HTTP client built without TLS).

mod ai;
mod capture;
mod local_model;
mod safety;
mod storage;
#[cfg(desktop)]
mod tray;

use tauri::Manager;

pub fn run() {
    let builder = tauri::Builder::default();

    // One copy at a time. Opening Undercue again brings the running copy to the
    // front instead of starting a second one that would compete for the same
    // hotkeys and files. It must be the first plugin registered. The new
    // launch's arguments are not used or logged.
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
        focus_main(app);
    }));

    builder
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(capture::CaptureWanted::default())
        .manage(safety::Safety::default())
        .setup(|app| {
            #[cfg(desktop)]
            tray::create(app.handle())?;
            safety::watch(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            storage::list_demos,
            storage::load_demo,
            storage::save_demo,
            storage::delete_demo,
            storage::save_source_pdf,
            storage::read_source_pdf,
            storage::copy_source_pdf,
            storage::load_prefs,
            storage::update_prefs,
            storage::data_dir,
            capture::set_capture_exclusion,
            capture::capture_status,
            safety::set_safety_shortcuts,
            safety::prompter_visibility,
            safety::set_click_through,
            safety::safety_state,
            ai::ai_models,
            ai::ai_chat,
            ai::ai_log,
        ])
        .on_permission_request(|webview, kind| {
            use tauri::webview::{PermissionKind, PermissionResponse};
            match kind {
                PermissionKind::Microphone if webview.label() == "prompter" => PermissionResponse::Allow,
                _ => PermissionResponse::Deny,
            }
        })
        .on_window_event(|window, event| {
            // Closing the main window quits the whole app (including a hidden
            // teleprompter window) so no process is left running.
            match event {
                tauri::WindowEvent::CloseRequested { .. } if window.label() == "main" => {
                    window.app_handle().exit(0);
                }
                // Moving to a monitor with a different scale can recreate native
                // surfaces; make sure capture protection is still in place.
                tauri::WindowEvent::ScaleFactorChanged { .. } if window.label() == "prompter" => {
                    if let Some(w) = window.app_handle().get_webview_window("prompter") {
                        capture::reassert(&w);
                    }
                }
                tauri::WindowEvent::Destroyed if window.label() == "prompter" => {
                    safety::on_prompter_closed(window.app_handle());
                }
                _ => {}
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running Undercue");
}

/// Show, restore and focus the main window. Errors are ignored: if the window
/// can't be brought forward, the running copy simply stays where it is.
#[cfg(desktop)]
pub(crate) fn focus_main(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}
