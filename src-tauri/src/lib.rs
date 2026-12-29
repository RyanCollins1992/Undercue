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
mod navigation;
mod safety;
mod storage;
#[cfg(desktop)]
mod tray;
mod versions;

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
        .plugin(navigation::init())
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
            storage::keep_version,
            storage::list_versions,
            storage::load_version,
            storage::save_source_file,
            storage::read_source_file,
            storage::copy_source_file,
            storage::load_prefs,
            storage::update_prefs,
            storage::data_dir,
            capture::set_capture_exclusion,
            capture::capture_status,
            safety::set_safety_shortcuts,
            safety::set_prompter_shortcuts,
            safety::prompter_visibility,
            safety::set_click_through,
            safety::safety_state,
            safety::borrow_keyboard,
            safety::return_keyboard,
            ai::ai_models,
            ai::ai_chat,
            ai::ai_log,
            navigation::open_prompter,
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
        .run(app_context())
        .expect("error while running Undercue");
}

/// While developing, pages come from Vite over the network, which the settings
/// that keep windows offline would block.
fn app_context() -> tauri::Context<tauri::Wry> {
    let mut context = context();
    if tauri::is_dev() {
        for window in &mut context.config_mut().app.windows {
            window.additional_browser_args = None;
        }
    }
    context
}

/// The app's configuration, including what each window may do (capabilities/).
fn context<R: tauri::Runtime>() -> tauri::Context<R> {
    tauri::generate_context!()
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

#[cfg(test)]
mod tests {
    use tauri::ipc::{CallbackFn, InvokeBody};
    use tauri::test::{get_ipc_response, mock_builder, INVOKE_KEY};
    use tauri::webview::InvokeRequest;
    use tauri::{WebviewUrl, WebviewWindowBuilder};

    /// Every command, and which windows may call it. The teleprompter can read
    /// a script but never change, delete or list them, and never reaches the AI.
    const ACCESS: [(&str, bool, bool); 26] = [
        // command, main window, teleprompter
        ("list_demos", true, false),
        ("load_demo", true, true),
        ("save_demo", true, false),
        ("delete_demo", true, false),
        ("keep_version", true, false),
        ("list_versions", true, false),
        ("load_version", true, false),
        ("save_source_file", true, false),
        ("read_source_file", true, false),
        ("copy_source_file", true, false),
        ("load_prefs", true, true),
        ("update_prefs", true, true),
        ("data_dir", true, false),
        ("set_capture_exclusion", false, true),
        ("capture_status", false, true),
        ("set_safety_shortcuts", true, false),
        ("set_prompter_shortcuts", false, true),
        ("prompter_visibility", true, true),
        ("set_click_through", true, true),
        ("safety_state", true, true),
        ("borrow_keyboard", false, true),
        ("return_keyboard", false, true),
        ("ai_models", true, false),
        ("ai_chat", true, false),
        ("ai_log", true, false),
        ("open_prompter", true, false),
    ];

    fn request(command: &str) -> InvokeRequest {
        InvokeRequest {
            cmd: command.into(),
            callback: CallbackFn(0),
            error: CallbackFn(1),
            url: if cfg!(windows) { "http://tauri.localhost" } else { "tauri://localhost" }.parse().unwrap(),
            body: InvokeBody::default(),
            headers: Default::default(),
            invoke_key: INVOKE_KEY.to_string(),
        }
    }

    #[test]
    fn each_window_can_call_only_its_own_commands() {
        // The real permissions with a stand-in for the commands: Tauri checks
        // the permission before the command is reached.
        let app = mock_builder()
            .invoke_handler(|invoke| {
                invoke.resolver.resolve("reached");
                true
            })
            .build(super::context())
            .unwrap();
        for label in ["main", "prompter", "another"] {
            let window = match tauri::Manager::get_webview_window(&app, label) {
                Some(window) => window,
                None => WebviewWindowBuilder::new(&app, label, WebviewUrl::default()).build().unwrap(),
            };
            for (command, main, prompter) in ACCESS {
                let reply = get_ipc_response(&window, request(command));
                let allowed = (label == "main" && main) || (label == "prompter" && prompter);
                assert_eq!(reply.is_ok(), allowed, "{command} from the {label} window: {reply:?}");
            }
        }
    }

    #[test]
    fn the_teleprompter_is_refused_built_in_functions_it_does_not_use() {
        let app = mock_builder().build(super::context()).unwrap();
        let window = WebviewWindowBuilder::new(&app, "prompter", WebviewUrl::default()).build().unwrap();
        for command in [
            "plugin:tray|remove_by_id",
            "plugin:tray|set_visible",
            "plugin:menu|new",
            "plugin:global-shortcut|register",
            "plugin:global-shortcut|unregister",
            "plugin:global-shortcut|unregister_all",
            "plugin:window|hide",
            "plugin:window|destroy",
            "plugin:webview|create_webview_window",
        ] {
            let error = get_ipc_response(&window, request(command)).unwrap_err().to_string();
            assert!(error.contains("not allowed") && !error.contains("not found"), "{command}: {error}");
        }
        for command in ["plugin:window|start_dragging", "plugin:window|is_visible", "plugin:window|scale_factor"] {
            let reply = get_ipc_response(&window, request(command));
            assert!(reply.is_ok(), "{command}: {reply:?}");
        }
    }

    #[test]
    fn no_page_can_create_a_window() {
        // A page could leave out the settings that keep a window off the network.
        let app = mock_builder().build(super::context()).unwrap();
        for label in ["main", "prompter"] {
            let window = match tauri::Manager::get_webview_window(&app, label) {
                Some(window) => window,
                None => WebviewWindowBuilder::new(&app, label, WebviewUrl::default()).build().unwrap(),
            };
            for command in ["plugin:webview|create_webview_window", "plugin:webview|create_webview", "plugin:window|create"] {
                let error = get_ipc_response(&window, request(command)).unwrap_err().to_string();
                assert!(error.contains("not allowed"), "{label} {command}: {error}");
            }
        }
    }

    #[test]
    fn every_command_has_a_decision() {
        let source = include_str!("lib.rs");
        let handler = source.split("generate_handler![").nth(1).unwrap().split(']').next().unwrap();
        let commands: Vec<_> = handler.split(',').filter_map(|c| c.trim().split("::").nth(1)).collect();
        assert_eq!(commands, ACCESS.map(|(command, ..)| command));
    }
}
