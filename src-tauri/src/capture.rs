//! Screen-capture protection for the teleprompter window.
//!
//! Windows: the documented `SetWindowDisplayAffinity` API with
//! `WDA_EXCLUDEFROMCAPTURE` (Windows 10 version 2004 / build 19041 and later).
//! Before calling it we check the window handle is valid, top-level and owned
//! by this process (the API only works for such windows), and afterwards we
//! read the value back with `GetWindowDisplayAffinity`.
//!
//! macOS: Tauri's `set_content_protected` (NSWindow sharingType = none). Apple
//! states there is no public API that reliably keeps a window out of
//! ScreenCaptureKit captures on macOS 15 and later, so the status is "limited".
//!
//! IMPORTANT: every status here describes what the *operating system accepted*.
//! None of them proves the window is absent from a meeting app's remote feed —
//! that can only be confirmed by looking at the shared screen from a second
//! device (see docs/MEETING_MODE.md).
//!
//! Status strings:
//!   "excluded"    – Windows accepted WDA_EXCLUDEFROMCAPTURE and reports it active
//!   "masked"      – older Windows: captures show a blank box instead of the window
//!   "limited"     – macOS: requested, but known not to work with every capture method
//!   "off"         – protection deliberately turned off
//!   "failed"      – the OS refused; the window WILL be visible in captures
//!   "unsupported" – no capture protection on this platform

use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{Manager, WebviewWindow};

/// Whether the presenter wants protection. Kept on the native side so it can be
/// reapplied before every show and after display changes, without the web page.
pub struct CaptureWanted(pub AtomicBool);
impl Default for CaptureWanted {
    fn default() -> Self { Self(AtomicBool::new(true)) }
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    pub status: &'static str,
    /// Technical detail for the settings panel (error code, reason), if any.
    pub detail: Option<String>,
    /// True when a periodic check found protection missing and put it back.
    pub reapplied: bool,
}

impl Report {
    pub fn new(status: &'static str) -> Self { Self { status, detail: None, reapplied: false } }
    #[allow(dead_code)] // used by the Windows and macOS implementations
    pub fn with(status: &'static str, detail: impl Into<String>) -> Self {
        Self { status, detail: Some(detail.into()), reapplied: false }
    }
}

/// Turn protection on or off for the calling window and remember the choice.
#[tauri::command]
pub fn set_capture_exclusion(window: WebviewWindow, enabled: bool) -> Report {
    window.app_handle().state::<CaptureWanted>().0.store(enabled, Ordering::SeqCst);
    imp::apply(&window, enabled)
}

/// Read the current state without changing it; if protection is wanted but
/// has been lost (window recreated, display change), apply it again.
#[tauri::command]
pub fn capture_status(window: WebviewWindow) -> Report {
    reassert(&window)
}

/// Re-apply protection if it is wanted and not currently active.
pub fn reassert(window: &WebviewWindow) -> Report {
    let wanted = window.app_handle().state::<CaptureWanted>().0.load(Ordering::SeqCst);
    if !wanted {
        return Report::new("off");
    }
    let now = imp::read(window);
    if now.status == "excluded" || now.status == "limited" || now.status == "unsupported" {
        return now;
    }
    let mut r = imp::apply(window, true);
    r.reapplied = true;
    r
}

#[cfg(windows)]
mod imp {
    use super::Report;
    use raw_window_handle::{HasWindowHandle, RawWindowHandle};
    use windows_sys::Win32::Foundation::{GetLastError, HWND};
    use windows_sys::Win32::System::Threading::GetCurrentProcessId;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetAncestor, GetWindowDisplayAffinity, GetWindowThreadProcessId, IsWindow,
        SetWindowDisplayAffinity, GA_ROOT, WDA_EXCLUDEFROMCAPTURE, WDA_MONITOR, WDA_NONE,
    };

    /// The window's native handle, checked before use.
    fn hwnd(window: &tauri::WebviewWindow) -> Result<HWND, String> {
        let handle = window.window_handle().map_err(|e| format!("No native window yet: {e}"))?;
        let RawWindowHandle::Win32(h) = handle.as_raw() else {
            return Err("Unexpected window handle type".into());
        };
        let hwnd = h.hwnd.get() as HWND;
        unsafe {
            if IsWindow(hwnd) == 0 {
                return Err("The window handle is not valid (window closed or recreated)".into());
            }
            if GetAncestor(hwnd, GA_ROOT) != hwnd {
                return Err("Not a top-level window; Windows only protects top-level windows".into());
            }
            let mut pid: u32 = 0;
            GetWindowThreadProcessId(hwnd, &mut pid);
            if pid != GetCurrentProcessId() {
                return Err("The window does not belong to Undercue".into());
            }
        }
        Ok(hwnd)
    }

    fn affinity(hwnd: HWND) -> Result<u32, u32> {
        let mut a: u32 = 0;
        if unsafe { GetWindowDisplayAffinity(hwnd, &mut a) } != 0 { Ok(a) } else { Err(unsafe { GetLastError() }) }
    }

    fn classify(a: u32) -> Report {
        match a {
            WDA_EXCLUDEFROMCAPTURE => Report::new("excluded"),
            WDA_MONITOR => Report::with("masked", "Windows reports WDA_MONITOR (Windows 10 before version 2004?)"),
            WDA_NONE => Report::new("off"),
            other => Report::with("failed", format!("Unexpected display affinity 0x{other:x}")),
        }
    }

    pub fn read(window: &tauri::WebviewWindow) -> Report {
        match hwnd(window) {
            Err(e) => Report::with("failed", e),
            Ok(h) => match affinity(h) {
                Ok(a) => classify(a),
                Err(code) => Report::with("failed", format!("GetWindowDisplayAffinity failed (error {code})")),
            },
        }
    }

    pub fn apply(window: &tauri::WebviewWindow, enabled: bool) -> Report {
        let h = match hwnd(window) {
            Ok(h) => h,
            Err(e) => return Report::with("failed", e),
        };
        unsafe {
            if !enabled {
                if SetWindowDisplayAffinity(h, WDA_NONE) == 0 {
                    return Report::with("failed", format!("Could not turn protection off (error {})", GetLastError()));
                }
                return Report::new("off");
            }
            if SetWindowDisplayAffinity(h, WDA_EXCLUDEFROMCAPTURE) == 0 {
                let code = GetLastError();
                // Fall back to WDA_MONITOR: the window shows as a blank box instead.
                if SetWindowDisplayAffinity(h, WDA_MONITOR) != 0 {
                    return Report::with("masked", format!("WDA_EXCLUDEFROMCAPTURE refused (error {code}); using WDA_MONITOR"));
                }
                return Report::with("failed", format!("SetWindowDisplayAffinity failed (error {code}, then {})", GetLastError()));
            }
        }
        // Verify: older Windows silently downgrades to WDA_MONITOR.
        match affinity(h) {
            Ok(a) => classify(a),
            Err(code) => Report::with("failed", format!("Protection set but could not be read back (error {code})")),
        }
    }
}

#[cfg(target_os = "macos")]
mod imp {
    use super::Report;
    const NOTE: &str = "macOS: sharingType = none was requested. Apple provides no API that reliably hides a window from ScreenCaptureKit (macOS 15+), so many meeting apps will still capture it.";

    pub fn read(_window: &tauri::WebviewWindow) -> Report { Report::with("limited", NOTE) }

    pub fn apply(window: &tauri::WebviewWindow, enabled: bool) -> Report {
        match window.set_content_protected(enabled) {
            Ok(()) if enabled => Report::with("limited", NOTE),
            Ok(()) => Report::new("off"),
            Err(e) => Report::with("failed", e.to_string()),
        }
    }
}

#[cfg(not(any(windows, target_os = "macos")))]
mod imp {
    use super::Report;
    pub fn read(_window: &tauri::WebviewWindow) -> Report { Report::new("unsupported") }
    pub fn apply(_window: &tauri::WebviewWindow, enabled: bool) -> Report {
        Report::new(if enabled { "unsupported" } else { "off" })
    }
}
