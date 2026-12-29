//! Presenter safety controls that must work even when the teleprompter's web
//! page is busy or unfocused: the panic hide/show hotkey and click-through.
//!
//! * Both hotkeys are registered here, on the native side, so pressing them
//!   hides the window directly — it does not depend on JavaScript running.
//! * Hiding first tells the page to blank the script, then hides the window.
//!   The app keeps running; pressing the hotkey again restores it.
//! * Click-through (mouse passes through the window) can only be switched on
//!   while its own hotkey is registered, so the presenter can always switch it
//!   off from the keyboard. Showing the window always switches it off.
//! * The main window offers the same actions as buttons (fallback if another
//!   app has taken a hotkey).
//! * Showing the window or switching click-through never keeps the keyboard
//!   focus away from the meeting app (see `keeping_focus`). The one exception is
//!   when the presenter asks to type, with the quick answers hotkey: the
//!   keyboard is borrowed, then given back (see `borrow_keyboard`).
//! * The teleprompter page's own hotkeys (next section, scrolling…) are registered
//!   here too, at its request. The page can't touch hotkeys itself, so asking
//!   for the keys of a safety hotkey never releases it or takes it over.
//! * Every few seconds, and after the PC wakes, `check` makes sure the hotkeys
//!   are registered and the window is still on top. It runs here so it also works
//!   while the teleprompter is hidden, when the hotkey matters most.

use serde::Serialize;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

use crate::capture;

const PROMPTER: &str = "prompter";
pub const EVENT: &str = "cue-safety";
/// Tells the page which of its hotkeys was pressed (the keys, as it gave them).
const PAGE_KEY: &str = "cue-shortcut";
/// Tells the page which of its hotkeys are not available.
const PAGE_KEYS_FAILED: &str = "cue-shortcuts-failed";

#[derive(Default)]
pub struct Safety {
    inner: Mutex<Inner>,
}

#[derive(Default)]
struct Inner {
    panic_key: Hotkey,
    click_key: Hotkey,
    click_through: bool,
    /// The teleprompter page's own hotkeys: those it asked for, and those registered.
    page_wanted: Vec<String>,
    page_held: Vec<String>,
    /// When one of the page's hotkeys was last pressed, and the window in front then.
    pressed: Option<(Instant, isize)>,
    /// The window to give the keyboard back to.
    borrowed_from: Option<isize>,
}

/// A safety hotkey: the keys the user chose, and the keys registered now.
#[derive(Default, Clone, Debug, PartialEq)]
struct Hotkey {
    wanted: Option<String>,
    held: Option<String>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SafetyState {
    /// The teleprompter window exists.
    pub open: bool,
    pub visible: bool,
    pub click_through: bool,
    pub panic_registered: bool,
    pub click_registered: bool,
    /// Why a hotkey could not be registered (shown to the presenter).
    pub panic_error: Option<String>,
    pub click_error: Option<String>,
}

fn state(app: &AppHandle) -> SafetyState { state_with(app, None) }

/// `visible` overrides the window system's answer right after we changed it
/// (some platforms report the new visibility only a moment later).
fn state_with(app: &AppHandle, visible: Option<bool>) -> SafetyState {
    let s = app.state::<Safety>();
    let g = s.inner.lock().unwrap();
    let w = app.get_webview_window(PROMPTER);
    SafetyState {
        open: w.is_some(),
        visible: w.is_some() && visible.unwrap_or_else(|| w.as_ref().and_then(|w| w.is_visible().ok()).unwrap_or(false)),
        click_through: g.click_through,
        panic_registered: g.panic_key.held.is_some(),
        click_registered: g.click_key.held.is_some(),
        panic_error: None,
        click_error: None,
    }
}

fn broadcast(app: &AppHandle) {
    let _ = app.emit(EVENT, state(app));
}

/// Runs `f`, which shows the teleprompter or changes its window style, and makes
/// sure it doesn't keep the keyboard focus it may have taken from another
/// program. On Windows the window library re-shows the window with `SW_SHOW`
/// after such changes, which activates it whenever Windows allows. If that took
/// the focus away from the meeting app, the focus goes straight back, so a key
/// held to unmute (Space) still reaches the meeting app. Must run on the main
/// thread, where the window library applies changes immediately; hotkey handlers
/// and synchronous commands both do.
fn keeping_focus<T>(w: &tauri::WebviewWindow, f: impl FnOnce() -> T) -> T {
    let before = focus::foreground();
    let out = f();
    focus::give_back_if_taken(before, w);
    out
}

/// Whether to hand the focus back: the teleprompter is now in front, and the
/// window that was in front before belongs to another program. If it was one of
/// Undercue's own windows, the presenter was using Undercue, so nothing changes.
/// Handles are plain numbers here so every case can be tested on any system.
fn should_give_back(before: isize, after: isize, prompter: isize, before_is_ours: bool) -> bool {
    before != 0 && prompter != 0 && after == prompter && before != prompter && !before_is_ours
}

/// The page may take the keyboard only just after the presenter pressed one of
/// its hotkeys, so a fault in the page can't take it from the meeting app.
fn may_borrow(since_press: Option<Duration>, visible: bool) -> bool {
    visible && since_press.is_some_and(|t| t < Duration::from_secs(2))
}

/// Only if the teleprompter still has it: the presenter may have clicked elsewhere.
fn should_return(from: isize, front: isize, prompter: isize) -> bool {
    from != 0 && from != prompter && prompter != 0 && front == prompter
}

#[cfg(windows)]
mod focus {
    use raw_window_handle::{HasWindowHandle, RawWindowHandle};
    use windows_sys::Win32::Foundation::HWND;
    use windows_sys::Win32::System::Threading::GetCurrentProcessId;
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId, SetForegroundWindow};

    pub fn foreground() -> isize {
        unsafe { GetForegroundWindow() as isize }
    }

    pub fn handle(w: &tauri::WebviewWindow) -> isize {
        match w.window_handle().map(|h| h.as_raw()) {
            Ok(RawWindowHandle::Win32(h)) => h.hwnd.get(),
            _ => 0,
        }
    }

    fn ours(hwnd: isize) -> bool {
        let mut pid: u32 = 0;
        unsafe {
            GetWindowThreadProcessId(hwnd as HWND, &mut pid);
            pid != 0 && pid == GetCurrentProcessId()
        }
    }

    /// Asks Windows directly. The window library's own call sends a made-up Alt
    /// key press when Windows refuses.
    pub fn give(hwnd: isize) -> bool {
        unsafe { SetForegroundWindow(hwnd as HWND) != 0 }
    }

    pub fn give_back_if_taken(before: isize, w: &tauri::WebviewWindow) {
        if super::should_give_back(before, foreground(), handle(w), before != 0 && ours(before)) {
            // Allowed: Undercue is the foreground process at this point.
            unsafe { SetForegroundWindow(before as HWND) };
        }
    }
}

#[cfg(not(windows))]
mod focus {
    pub fn foreground() -> isize { 0 }
    pub fn handle(_w: &tauri::WebviewWindow) -> isize { 0 }
    pub fn give(_hwnd: isize) -> bool { false }
    pub fn give_back_if_taken(_before: isize, _w: &tauri::WebviewWindow) {}
}

/// Always-on-top, asked of Windows directly. The window library remembers that it
/// set this once and ignores further requests, so it can't put back a setting
/// that Windows has dropped.
#[cfg(windows)]
mod topmost {
    use windows_sys::Win32::Foundation::HWND;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetWindowLongPtrW, SetWindowPos, GWL_EXSTYLE, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, WS_EX_TOPMOST,
    };

    pub fn is_set(w: &tauri::WebviewWindow) -> bool {
        let h = super::focus::handle(w);
        h != 0 && unsafe { GetWindowLongPtrW(h as HWND, GWL_EXSTYLE) } as u32 & WS_EX_TOPMOST != 0
    }

    /// Puts the window above the others without giving it the keyboard focus.
    pub fn raise(w: &tauri::WebviewWindow) {
        let h = super::focus::handle(w);
        if h != 0 {
            unsafe { SetWindowPos(h as HWND, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE) };
        }
    }
}

#[cfg(not(windows))]
mod topmost {
    pub fn is_set(_w: &tauri::WebviewWindow) -> bool { true }
    pub fn raise(w: &tauri::WebviewWindow) { let _ = w.set_always_on_top(true); }
}

fn set_click_through_inner(app: &AppHandle, enabled: bool) -> Result<bool, String> {
    let s = app.state::<Safety>();
    {
        let mut g = s.inner.lock().unwrap();
        if enabled && g.click_key.held.is_none() {
            return Err("Click-through needs its keyboard shortcut, so you can always switch it off. That shortcut is not available (another app may be using it).".into());
        }
        if let Some(w) = app.get_webview_window(PROMPTER) {
            keeping_focus(&w, || w.set_ignore_cursor_events(enabled)).map_err(|e| e.to_string())?;
        } else if enabled {
            return Err("The teleprompter is not open.".into());
        }
        g.click_through = enabled;
    }
    broadcast(app);
    Ok(enabled)
}

/// Hide or show the teleprompter. Returns whether it is visible afterwards.
fn visibility(app: &AppHandle, action: &str) -> Result<bool, String> {
    let Some(w) = app.get_webview_window(PROMPTER) else { return Ok(false) };
    let visible = w.is_visible().map_err(|e| e.to_string())?;
    let show = match action { "show" => true, "hide" => false, _ => !visible };
    if show {
        // protection back on before the first visible frame
        capture::reassert(&w);
        let _ = set_click_through_inner(app, false);
        let _ = w.emit_to(PROMPTER, "cue-blank", false);
        keeping_focus(&w, || -> Result<(), String> {
            w.show().map_err(|e| e.to_string())?;
            topmost::raise(&w);
            Ok(())
        })?;
    } else {
        // blank the script first, then hide; the hide does not wait for the page
        let _ = w.emit_to(PROMPTER, "cue-blank", true);
        let borrowed = app.state::<Safety>().inner.lock().unwrap().borrowed_from.take();
        let had_keyboard = borrowed.is_some_and(|from| should_return(from, focus::foreground(), focus::handle(&w)));
        w.hide().map_err(|e| e.to_string())?;
        if let Some(from) = borrowed.filter(|_| had_keyboard) {
            focus::give(from);
        }
    }
    let _ = app.emit(EVENT, state_with(app, Some(show)));
    Ok(show)
}

fn register_panic(app: &AppHandle, keys: &str) -> Result<(), String> {
    app.global_shortcut()
        .on_shortcut(keys, |app, _sc, ev| {
            if ev.state() == ShortcutState::Pressed {
                let _ = visibility(app, "toggle");
            }
        })
        .map_err(|e| e.to_string())
}

fn register_click(app: &AppHandle, keys: &str) -> Result<(), String> {
    app.global_shortcut()
        .on_shortcut(keys, |app, _sc, ev| {
            if ev.state() == ShortcutState::Pressed {
                let on = app.state::<Safety>().inner.lock().unwrap().click_through;
                let _ = set_click_through_inner(app, !on);
            }
        })
        .map_err(|e| e.to_string())
}

/// What `refresh` did: None if nothing was needed.
type Refreshed = Option<Result<(), String>>;

/// Registers the hotkey if it isn't registered, or afresh after the PC woke up:
/// Windows offers no way to ask whether a registration survived. Returns None if
/// there was nothing to do.
fn refresh(
    key: &mut Hotkey,
    woke: bool,
    release: impl FnOnce(&str),
    register: impl FnOnce(&str) -> Result<(), String>,
) -> Refreshed {
    let wanted = key.wanted.clone()?;
    if key.held.is_some() && !woke {
        return None;
    }
    if let Some(held) = key.held.take() {
        release(&held);
    }
    let result = register(&wanted);
    if result.is_ok() {
        key.held = Some(wanted);
    }
    Some(result)
}

/// Runs `refresh` for both hotkeys. The lock is not held while registering,
/// because that goes through the main thread's message handling.
fn refresh_hotkeys(app: &AppHandle, woke: bool) -> (Refreshed, Refreshed) {
    let s = app.state::<Safety>();
    let (mut panic, mut click) = {
        let g = s.inner.lock().unwrap();
        (g.panic_key.clone(), g.click_key.clone())
    };
    let release = |k: &str| { let _ = app.global_shortcut().unregister(k); };
    let panic_res = refresh(&mut panic, woke, release, |k| register_panic(app, k));
    let click_res = refresh(&mut click, woke, release, |k| register_click(app, k));
    let click_lost = click.held.is_none();
    let must_turn_off = {
        let mut g = s.inner.lock().unwrap();
        g.panic_key = panic;
        g.click_key = click;
        click_lost && g.click_through
    };
    // without its hotkey, click-through must not stay on
    if must_turn_off {
        let _ = set_click_through_inner(app, false);
    }
    (panic_res, click_res)
}

/// Splits the page's hotkeys into those to register and those to refuse: anything
/// with the same keys as a safety hotkey (even one still waiting for another app
/// to let go of its keys), repeats, and keys that would take over
/// normal typing (they need Ctrl, Alt or the Windows key).
fn page_hotkeys(g: &Inner) -> (Vec<String>, Vec<String>) {
    let parse = |keys: &String| keys.parse::<Shortcut>().ok();
    let mut used: Vec<u32> = [&g.panic_key, &g.click_key].iter().filter_map(|k| k.wanted.as_ref()).filter_map(parse).map(|k| k.id()).collect();
    g.page_wanted.iter().cloned().partition(|keys| {
        let Some(k) = parse(keys) else { return false };
        let ok = k.mods.intersects(Modifiers::CONTROL | Modifiers::ALT | Modifiers::SUPER) && !used.contains(&k.id());
        used.push(k.id());
        ok
    })
}

fn release_page_hotkeys(app: &AppHandle) {
    let held = std::mem::take(&mut app.state::<Safety>().inner.lock().unwrap().page_held);
    for keys in held {
        let _ = app.global_shortcut().unregister(keys.as_str());
    }
}

/// Registers the page's hotkeys afresh. Returns those that are not available.
fn register_page_hotkeys(app: &AppHandle) -> Vec<String> {
    release_page_hotkeys(app);
    let (allowed, mut failed) = page_hotkeys(&app.state::<Safety>().inner.lock().unwrap());
    let (held, taken): (Vec<_>, Vec<_>) = allowed.into_iter().partition(|keys| {
        let pressed = keys.clone();
        app.global_shortcut()
            .on_shortcut(keys.as_str(), move |app, _sc, ev| {
                if ev.state() == ShortcutState::Pressed {
                    app.state::<Safety>().inner.lock().unwrap().pressed = Some((Instant::now(), focus::foreground()));
                    let _ = app.emit_to(PROMPTER, PAGE_KEY, &pressed);
                }
            })
            .is_ok()
    });
    app.state::<Safety>().inner.lock().unwrap().page_held = held;
    failed.extend(taken);
    failed
}

/// Sets the teleprompter page's own hotkeys (none, to release them). Returns
/// those that are not available.
#[tauri::command]
pub fn set_prompter_shortcuts(app: AppHandle, keys: Vec<String>) -> Vec<String> {
    app.state::<Safety>().inner.lock().unwrap().page_wanted = keys;
    register_page_hotkeys(&app)
}

/// Gives the teleprompter the keyboard, for typing in quick answers. Returns
/// whether it has it: Windows may refuse, and then the presenter has to click.
#[tauri::command]
pub fn borrow_keyboard(app: AppHandle) -> bool {
    let Some(w) = app.get_webview_window(PROMPTER) else { return false };
    let s = app.state::<Safety>();
    let pressed = s.inner.lock().unwrap().pressed.take();
    if !may_borrow(pressed.map(|(at, _)| at.elapsed()), w.is_visible().unwrap_or(false)) {
        return false;
    }
    let ok = focus::give(focus::handle(&w));
    if ok {
        s.inner.lock().unwrap().borrowed_from = pressed.map(|(_, from)| from);
    }
    ok
}

/// Gives the keyboard back to the window that had it before `borrow_keyboard`.
#[tauri::command]
pub fn return_keyboard(app: AppHandle) {
    let from = app.state::<Safety>().inner.lock().unwrap().borrowed_from.take();
    if let (Some(from), Some(w)) = (from, app.get_webview_window(PROMPTER)) {
        if should_return(from, focus::foreground(), focus::handle(&w)) {
            focus::give(from);
        }
    }
}

/// Register (or re-register) the two safety hotkeys. Returns what worked.
#[tauri::command]
pub fn set_safety_shortcuts(app: AppHandle, panic: String, click_through: String) -> SafetyState {
    let same = click_through == panic;
    let old = {
        let s = app.state::<Safety>();
        let mut g = s.inner.lock().unwrap();
        let old = [g.panic_key.held.take(), g.click_key.held.take()];
        g.panic_key.wanted = Some(panic);
        g.click_key.wanted = (!same).then_some(click_through);
        old
    };
    for k in old.into_iter().flatten() {
        let _ = app.global_shortcut().unregister(k.as_str());
    }
    // The page's hotkeys step aside, so the safety hotkeys get their keys first.
    release_page_hotkeys(&app);
    let (panic_res, click_res) = refresh_hotkeys(&app, false);
    let _ = app.emit_to(PROMPTER, PAGE_KEYS_FAILED, register_page_hotkeys(&app));
    let mut st = state(&app);
    st.panic_error = panic_res.and_then(Result::err);
    st.click_error = if same { Some("Same keys as the hide/show shortcut".into()) } else { click_res.and_then(Result::err) };
    let _ = app.emit(EVENT, st.clone());
    st
}

const CHECK_EVERY: Duration = Duration::from_secs(4);

/// On Windows, the time between two checks includes any time the PC spent asleep.
fn woke_up(gap: Duration) -> bool { gap >= CHECK_EVERY * 3 }

/// Raise the teleprompter if Windows dropped always-on-top, and once after waking.
/// Not otherwise: raising it every few seconds would cover other apps' menus.
fn should_raise(visible: bool, topmost: bool, woke: bool) -> bool { visible && (woke || !topmost) }

/// Checks the safety controls for as long as Undercue runs. The thread only
/// keeps time; the check itself runs on the main thread, like the hotkeys.
pub fn watch(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        let mut last = Instant::now();
        loop {
            std::thread::sleep(CHECK_EVERY);
            let now = Instant::now();
            let woke = woke_up(now - last);
            last = now;
            let handle = app.clone();
            if app.run_on_main_thread(move || check(&handle, woke)).is_err() {
                return; // Undercue is closing
            }
        }
    });
}

fn check(app: &AppHandle, woke: bool) {
    let held = |app: &AppHandle| {
        let st = state(app);
        (st.panic_registered, st.click_registered)
    };
    let before = held(app);
    refresh_hotkeys(app, woke);
    if woke {
        let _ = app.emit_to(PROMPTER, PAGE_KEYS_FAILED, register_page_hotkeys(app));
    }
    if held(app) != before {
        broadcast(app);
    }
    if let Some(w) = app.get_webview_window(PROMPTER) {
        if should_raise(w.is_visible().unwrap_or(false), topmost::is_set(&w), woke) {
            topmost::raise(&w);
        }
    }
}

/// Tray menu: hide the teleprompter if it is showing, show it if it is hidden.
pub fn toggle_teleprompter(app: &AppHandle) {
    let _ = visibility(app, "toggle");
}

/// Tray menu: give the mouse back to the windows underneath.
pub fn click_through_off(app: &AppHandle) {
    let _ = set_click_through_inner(app, false);
}

#[tauri::command]
pub fn prompter_visibility(app: AppHandle, action: String) -> Result<bool, String> {
    visibility(&app, &action)
}

#[tauri::command]
pub fn set_click_through(app: AppHandle, enabled: bool) -> Result<bool, String> {
    set_click_through_inner(&app, enabled)
}

#[tauri::command]
pub fn safety_state(app: AppHandle) -> SafetyState {
    state(&app)
}

/// Called when the teleprompter window is destroyed: click-through cannot
/// carry over into a new window, and the page's hotkeys go back to other apps.
pub fn on_prompter_closed(app: &AppHandle) {
    {
        let s = app.state::<Safety>();
        let mut g = s.inner.lock().unwrap();
        g.click_through = false;
        g.page_wanted.clear();
        g.borrowed_from = None;
    }
    release_page_hotkeys(app);
    broadcast(app);
}

#[cfg(test)]
mod tests {
    use super::{may_borrow, page_hotkeys, refresh, should_give_back, should_return, Inner, should_raise, woke_up, Hotkey, CHECK_EVERY};
    use std::cell::RefCell;
    use std::time::Duration;

    const MEETING: isize = 100; // another program's window, e.g. Teams
    const MAIN: isize = 200; // Undercue's main window
    const PROMPTER: isize = 300;

    #[test]
    fn the_page_gets_the_keyboard_only_just_after_its_hotkey() {
        let secs = Duration::from_secs;
        assert!(may_borrow(Some(Duration::from_millis(50)), true));
        assert!(!may_borrow(Some(secs(2)), true), "too late");
        assert!(!may_borrow(None, true), "no key was pressed");
        assert!(!may_borrow(Some(secs(0)), false), "the teleprompter is hidden");
    }

    #[test]
    fn a_borrowed_keyboard_goes_back_unless_the_presenter_moved_on() {
        assert!(should_return(MEETING, PROMPTER, PROMPTER));
        assert!(!should_return(MEETING, 400, PROMPTER), "another window was clicked");
        assert!(!should_return(PROMPTER, PROMPTER, PROMPTER), "the teleprompter had it already");
        assert!(!should_return(0, PROMPTER, PROMPTER), "nothing had it");
    }

    #[test]
    fn focus_taken_from_another_program_goes_back() {
        assert!(should_give_back(MEETING, PROMPTER, PROMPTER, false));
    }

    #[test]
    fn focus_is_left_alone_otherwise() {
        // Windows kept the meeting app in front: nothing to do.
        assert!(!should_give_back(MEETING, MEETING, PROMPTER, false));
        // The presenter was in Undercue's main window (opening Meeting Mode).
        assert!(!should_give_back(MAIN, PROMPTER, PROMPTER, true));
        // The teleprompter already had the focus.
        assert!(!should_give_back(PROMPTER, PROMPTER, PROMPTER, true));
        // No window was in front before, or the teleprompter handle is unknown.
        assert!(!should_give_back(0, PROMPTER, PROMPTER, false));
        assert!(!should_give_back(MEETING, 0, 0, false));
        // Something else came to the front: not the teleprompter's doing.
        assert!(!should_give_back(MEETING, 400, PROMPTER, false));
    }

    /// Refreshes `key` against a fake Windows and returns what was asked of it.
    fn run(key: &mut Hotkey, woke: bool, accept: bool) -> (Option<Result<(), String>>, Vec<String>) {
        let calls = RefCell::new(Vec::new());
        let result = refresh(
            key,
            woke,
            |k| calls.borrow_mut().push(format!("release {k}")),
            |k| {
                calls.borrow_mut().push(format!("register {k}"));
                if accept { Ok(()) } else { Err("taken".into()) }
            },
        );
        (result, calls.into_inner())
    }

    fn hotkey(wanted: Option<&str>, held: Option<&str>) -> Hotkey {
        Hotkey { wanted: wanted.map(Into::into), held: held.map(Into::into) }
    }

    /// The safety hotkeys here are wanted but not registered, as when another app has them.
    fn split(page: &[&str], safety: &[&str]) -> (Vec<String>, Vec<String>) {
        let key = |i: usize| Hotkey { wanted: safety.get(i).map(|k| k.to_string()), held: None };
        let page_wanted = page.iter().map(|k| k.to_string()).collect();
        page_hotkeys(&Inner { panic_key: key(0), click_key: key(1), page_wanted, ..Default::default() })
    }

    #[test]
    fn the_page_never_gets_the_keys_of_a_safety_hotkey() {
        let (allowed, refused) = split(&["Control+Alt+PageDown", "Control+Alt+H", "Control+Alt+T"], &["Control+Alt+H", "Control+Alt+T"]);
        assert_eq!(allowed, ["Control+Alt+PageDown"]);
        assert_eq!(refused, ["Control+Alt+H", "Control+Alt+T"]);
        // The same keys written another way are still the same keys.
        assert_eq!(split(&["alt+ctrl+KeyH"], &["Control+Alt+H"]).1, ["alt+ctrl+KeyH"]);
    }

    #[test]
    fn the_page_cannot_take_over_normal_typing_or_repeat_a_hotkey() {
        for keys in ["A", "Space", "F9", "Shift+A", "", "nonsense"] {
            assert_eq!(split(&[keys], &[]), (vec![], vec![keys.to_string()]), "{keys}");
        }
        for keys in ["Control+J", "Alt+J", "Super+J"] {
            assert_eq!(split(&[keys], &[]).0, [keys]);
        }
        assert_eq!(split(&["Control+J", "Control+J"], &[]), (vec!["Control+J".into()], vec!["Control+J".into()]));
    }

    #[test]
    fn a_working_hotkey_is_left_alone() {
        let mut k = hotkey(Some("H"), Some("H"));
        assert_eq!(run(&mut k, false, true), (None, vec![]));
        assert_eq!(k, hotkey(Some("H"), Some("H")));
    }

    #[test]
    fn a_hotkey_another_app_had_taken_is_tried_again_until_it_works() {
        let mut k = hotkey(Some("H"), None);
        assert_eq!(run(&mut k, false, false), (Some(Err("taken".into())), vec!["register H".to_string()]));
        assert_eq!(k.held, None);
        assert_eq!(run(&mut k, false, true), (Some(Ok(())), vec!["register H".to_string()]));
        assert_eq!(k.held.as_deref(), Some("H"));
        assert_eq!(run(&mut k, false, true), (None, vec![]));
    }

    #[test]
    fn after_waking_a_hotkey_is_released_and_registered_afresh() {
        let mut k = hotkey(Some("H"), Some("H"));
        assert_eq!(run(&mut k, true, true), (Some(Ok(())), vec!["release H".to_string(), "register H".to_string()]));
        assert_eq!(k.held.as_deref(), Some("H"));
        // Lost while asleep to another app: reported as not held, so it is retried.
        assert_eq!(run(&mut k, true, false).0, Some(Err("taken".into())));
        assert_eq!(k.held, None);
        assert_eq!(k.wanted.as_deref(), Some("H"));
    }

    #[test]
    fn a_hotkey_nobody_asked_for_is_never_registered() {
        assert_eq!(run(&mut hotkey(None, None), false, true), (None, vec![]));
        assert_eq!(run(&mut hotkey(None, None), true, true), (None, vec![]));
    }

    #[test]
    fn a_long_gap_between_checks_means_the_pc_was_asleep() {
        assert!(!woke_up(CHECK_EVERY));
        assert!(!woke_up(CHECK_EVERY * 2)); // a busy moment
        assert!(woke_up(CHECK_EVERY * 3));
        assert!(woke_up(Duration::from_secs(8 * 3600)));
    }

    #[test]
    fn raised_only_when_showing_and_no_longer_on_top_or_just_woken() {
        assert!(should_raise(true, false, false));
        assert!(should_raise(true, true, true));
        // Already on top: raising it anyway would cover other apps' menus every few seconds.
        assert!(!should_raise(true, true, false));
        for (topmost, woke) in [(false, false), (false, true), (true, false), (true, true)] {
            assert!(!should_raise(false, topmost, woke), "hidden by the presenter");
        }
    }
}
