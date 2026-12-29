# Microsoft Teams and screen-sharing privacy

## What Undercue does

When the teleprompter opens, Undercue calls the documented Windows API `SetWindowDisplayAffinity(hwnd, WDA_EXCLUDEFROMCAPTURE)` on the teleprompter window. It then reads the setting back with `GetWindowDisplayAffinity` to confirm that Windows accepted it (`src-tauri/src/capture.rs`). The badge in the teleprompter header shows the result:

| Badge | Meaning |
|---|---|
| **Protected** (green) | Windows confirmed the exclusion. Capture tools that use standard Windows capture should not show the window. |
| **Masked** (amber) | Older Windows (before Windows 10 version 2004). The window may appear as a blank box in captures. |
| **Limited** (amber) | macOS: requested, but macOS 15+ capture (ScreenCaptureKit) usually ignores it. |
| **Visible** (red) | Windows refused, or protection is turned off. The teleprompter **will** be visible if you share your whole screen. |

"Protected" means **Windows accepted the setting**. It is not a check of what your meeting's viewers receive; only the test below shows that.

Before calling the API, Undercue checks that the handle is a valid, top-level window owned by Undercue. Any Windows error code is shown in the display settings. While the teleprompter is visible, Undercue re-checks protection every 4 seconds, after moving to a display with a different scale, and before every show (including after panic hide). If protection was lost, Undercue puts it back and tells you. The full test matrix (Teams, Zoom, Meet, Webex; whole screen and single window; sleep/wake; monitors) is in [MEETING_MODE.md](MEETING_MODE.md).

Undercue does not record meetings, capture audio or video, read Teams messages, access your Teams account or watch other apps.

## What is not guaranteed

- Microsoft describes this setting as **not a security feature**. It only affects capture through supported Windows APIs. Undercue cannot guarantee how every version of Teams (new Teams, classic Teams, Teams in a browser) or any other tool captures the screen.
- It requires desktop composition (always on in Windows 10/11) and Windows 10 version 2004 or later for full exclusion.
- Remote-desktop sessions, virtual machines, screen recorders that use other capture methods, and anyone photographing your screen are not covered.
- Your company's endpoint or DLP software might change capture behaviour.

**Tested in one real call so far, on Discord.** On a Windows 11 PC, with the whole screen shared, the other people in the call could not see the teleprompter. They could see Undercue's main window, which is never hidden: it shows your script names, so minimise it before you share.

**Teams, Zoom, Google Meet and Webex have not been tested.** Nor have call recordings, or sharing a single window. A result in one app says nothing about another, so run the test below with the app you use before relying on it.

## Test procedure (5 minutes, do it before the real demo)

1. Start a Teams meeting with only yourself, or with a colleague on another device.
2. Open Undercue → **Start teleprompter**. Check that the badge says **Protected**.
3. In Teams, choose **Share → Screen** (entire screen).
4. Look at what attendees see: join from your phone, ask your colleague, or check the Teams self-preview.
   - Expected: the teleprompter is not visible at all, and the content behind it shows instead.
   - If you see a black or blank box, the window is masked rather than excluded. Use the safest setup below.
   - If you can read the teleprompter, do not share your whole screen with Undercue open.
5. Repeat with **Share → Window** (only the browser or app you demonstrate). The teleprompter should not appear, because it is not that window.
6. If you use multiple monitors, test the share on the monitor where the teleprompter sits.

## Safest configuration (recommended)

1. **Share a single window, not your whole screen.** In Teams choose the specific browser or application window you are demonstrating. The teleprompter is a separate window and is not part of that share, whatever the capture-exclusion result. Your own demo plan already recommends this ("share only the browser window with the app").
2. Keep **Hide from screen capture** turned on (Settings or the teleprompter's display panel) as a second layer.
3. If you have two monitors, put the teleprompter on the monitor you are **not** sharing.
4. Keep the hide hotkey (Ctrl + Alt + H) in mind in case you switch to full-screen sharing.
