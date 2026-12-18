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
    /// True when a periodic check found protection missing, applied it again,
    /// and the status changed as a result. Never true for a repeat of the same state.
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
    reassert_with(wanted, || imp::read(window), || imp::apply(window, true))
}

/// Statuses that applying protection again cannot improve: it is active
/// ("excluded"), as good as this Windows version allows ("masked"), as good as
/// macOS allows ("limited"), or not available at all ("unsupported").
fn is_settled(status: &str) -> bool {
    matches!(status, "excluded" | "masked" | "limited" | "unsupported")
}

/// The decision behind `reassert`, kept free of window handles so every case
/// can be tested on any operating system. `read` reports the current state;
/// `apply` turns protection on and reports the result.
fn reassert_with(wanted: bool, read: impl FnOnce() -> Report, apply: impl FnOnce() -> Report) -> Report {
    if !wanted {
        return Report::new("off");
    }
    let before = read();
    if is_settled(before.status) {
        return before;
    }
    let mut after = apply();
    after.reapplied = after.status != before.status;
    after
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

    pub(super) fn classify(a: u32) -> Report {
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

#[cfg(test)]
mod tests {
    use super::{reassert_with, Report};
    use std::cell::Cell;

    const ALL: [&str; 6] = ["excluded", "masked", "limited", "off", "failed", "unsupported"];

    /// Runs the decision with a fake window: `current` is what a read reports,
    /// `after` what applying protection reports. Returns the report and whether
    /// protection was applied.
    fn run(wanted: bool, current: &'static str, after: &'static str) -> (Report, bool) {
        let applied = Cell::new(false);
        let report = reassert_with(
            wanted,
            || Report::with(current, "read"),
            || { applied.set(true); Report::with(after, "applied") },
        );
        (report, applied.get())
    }

    #[test]
    fn not_wanted_reports_off_and_touches_nothing() {
        for current in ALL {
            let (report, applied) = run(false, current, "excluded");
            assert_eq!(report, Report::new("off"), "current {current}");
            assert!(!applied, "current {current}");
        }
    }

    #[test]
    fn settled_statuses_are_left_alone() {
        // "masked" is the best older Windows can do: re-applying it every few
        // seconds changes nothing and used to repeat a warning (review R10).
        for current in ["excluded", "masked", "limited", "unsupported"] {
            let (report, applied) = run(true, current, "excluded");
            assert!(!applied, "current {current}");
            assert_eq!(report, Report::with(current, "read"));
            assert!(!report.reapplied);
        }
    }

    #[test]
    fn lost_protection_is_applied_again() {
        for current in ["off", "failed"] {
            for after in ALL {
                let (report, applied) = run(true, current, after);
                assert!(applied, "current {current}");
                assert_eq!(report.status, after);
                assert_eq!(report.detail.as_deref(), Some("applied"));
                // A notice only when something actually changed.
                assert_eq!(report.reapplied, after != current, "current {current}, after {after}");
            }
        }
    }

    #[test]
    fn every_combination_is_covered() {
        // The whole table: never applies when not wanted or settled, always
        // applies otherwise, and never claims a change that didn't happen.
        for wanted in [false, true] {
            for current in ALL {
                for after in ALL {
                    let (report, applied) = run(wanted, current, after);
                    let should_apply = wanted && matches!(current, "off" | "failed");
                    assert_eq!(applied, should_apply, "wanted {wanted}, current {current}");
                    if report.reapplied {
                        assert!(applied && report.status != current);
                    }
                }
            }
        }
    }
}

#[cfg(all(test, windows))]
mod windows_tests {
    use super::imp::classify;
    use windows_sys::Win32::UI::WindowsAndMessaging::{WDA_EXCLUDEFROMCAPTURE, WDA_MONITOR, WDA_NONE};

    #[test]
    fn affinity_values_map_to_statuses() {
        assert_eq!(classify(WDA_EXCLUDEFROMCAPTURE).status, "excluded");
        assert_eq!(classify(WDA_EXCLUDEFROMCAPTURE).detail, None, "Protected shows no error code");
        assert_eq!(classify(WDA_MONITOR).status, "masked");
        assert_eq!(classify(WDA_NONE).status, "off");
        assert_eq!(classify(0x42).status, "failed");
    }
}
