# Meeting Mode

Meeting Mode is a compact teleprompter for Teams, Zoom, Google Meet, Webex, webinars, interviews and online demos. It sits just under your webcam so your eyes stay near the camera. It stays on top of the meeting window, and asks the operating system to keep it out of screen sharing.

## Using it

1. Open Undercue.
2. Find your script in the library.
3. Click **Meeting mode** on the script card (or in the editor).
4. Join your meeting as usual.
5. Present. Press **Ctrl + Alt + H** at any time to hide the script instantly, and press it again to bring it back.

The first time, Undercue places the window at the top centre of your main display, under a typical laptop or monitor webcam. Move or resize it as you like. Undercue remembers the Meeting Mode position, size and display separately from the normal teleprompter, and restores them next time. If that display is no longer connected, it places the window under the webcam of the main display instead.

## What is on screen

| Area | What it shows |
|---|---|
| Top bar | Section number and title, elapsed time, capture-protection status, script view (Full / Prompts / Keys), voice following, layout settings, Hide, End |
| Reminder strip | The section's first reminder ("Don't forget…") and time spent in the section against its planned minutes (changes colour when time is short, red when over). With planned minutes in the script, also whether you are ahead or behind |
| Script | The current section in the chosen script view. A faint line marks the **reading line**, where voice following keeps the line you are reading |
| Voice strip | Listening state, "Off script" when you have stepped away from the script, your pace in words per minute, and "End of section" when you reach the end. It also appears if auto-scroll has a problem with the microphone |
| Bottom bar | Previous, progress through the sections (click to jump), Next |

## Script views

Switch at any time with the buttons in the top bar or **Ctrl + Alt + M**.

- **Full script:** your complete prepared sentences.
- **Smart prompts:** the opening of each paragraph, cut at a natural pause, plus your reminders.
- **Keywords:** only the names, numbers and most distinctive words of each paragraph (up to four).

Prompts and keywords are taken from your own script by fixed rules. Every word shown is a word you wrote, in the same order, so nothing is invented and no AI is involved. Action cues (▸ lines) are always shown in full. Voice following works in all three views: in the short views, the line for the paragraph you are speaking is highlighted and kept at the reading line.

## Quick answers (📖 in the top bar)

Press **Ctrl + Alt + Q**, type a word from the question, and press **Enter** to show that line from your Reference sections. The same keys take you back to your place in the script. The 📖 button appears only if the script has a Reference section.

**This is the one time Undercue takes the keyboard from your meeting app**, and only because you pressed the hotkey. Until you choose a line or press Esc, Space won't unmute you in Teams or Zoom. Then the keyboard goes back. More in the [user guide](USER_GUIDE.md#4-present).

## Layout settings (⚙ in the top bar)

- **Under webcam:** Left, Centre or Right of the chosen display. Use Left or Right for an external webcam that is not centred.
- **Display:** which monitor to use, when more than one is connected.
- **Text:** left-aligned or centred, text size, reading-line height (15–60%), background opacity.
- **Lock position and size**, and **Show timer**.
- **Microphone:** which microphone voice following and "pause when I stop talking" use. If the chosen one is missing when you start, Undercue falls back to the system default. If it's unplugged while in use, Undercue tells you and waits for you.
- **Hide from screen capture**, with the exact status and any Windows error code.
- **Click-through** (see below).

## Panic hide

- **Ctrl + Alt + H** (configurable in Settings) works while Teams, Zoom or any other app is focused.
- It is registered by Undercue's native code, not the web page, so it still works if the teleprompter page is busy.
- Hiding first blanks the script, then hides the window. Voice following and auto-scroll stop, and their hotkeys do nothing until you show it again, so the microphone can't come on while it's hidden. The app keeps running.
- Pressing it again shows the window. Capture protection is re-checked before the window becomes visible, and click-through is switched off.
- Showing the window, or switching click-through with its hotkey, leaves the keyboard with your meeting app. If Windows lets the teleprompter take the focus, Undercue gives it straight back, so holding Space to unmute still goes to Teams or Zoom.
- **Fallbacks:**
  - While the teleprompter is open, the main Undercue window shows a control bar with **Hide/Show**, **Turn off click-through** and **End**.
  - If another app already uses the hotkey, the bar says so, and the buttons do the same job.
  - The eye button in the teleprompter's own top bar also hides it.
  - The **Undercue icon in the system tray** works even when the main window is buried behind the meeting. Click it (left or right) for **Hide or show the teleprompter**, **Turn off click-through**, **Open Undercue** and **Quit Undercue**.

The tray icon starts in the hidden icons (the **^** arrow next to the clock), because that is where Windows 11 puts new icons. To keep it in view, drag it out next to the clock, or turn Undercue on in **Settings → Personalization → Taskbar → Other system tray icons**. From the keyboard: press **Win + B**, then **Enter** to open the hidden icons, use the arrow keys to reach Undercue if it isn't already selected, and press **Enter** for its menu. Choose an item with the arrow keys and Enter. If Teams or Zoom is full-screen and hides the taskbar, use the keyboard route or leave full-screen first.

## Click-through

Click-through lets mouse clicks pass through the teleprompter to the window behind it. For example, you can click the Teams "Leave" button even when the script is over it.

- It is off by default and is never remembered between sessions.
- It can only be switched on while its own hotkey (**Ctrl + Alt + T**) is registered, so you can always turn it off from the keyboard. If the hotkey is unavailable, the option is disabled and says why.
- While it is on, the teleprompter shows a dashed outline and a "Click-through on" badge. The main window's bar and the tray icon's menu also have a **Turn off click-through** button.
- Showing the window with the panic hotkey always switches it off.

## Screen-capture protection: what Undercue can and cannot tell you

Undercue reports **what the operating system accepted**, not what your meeting's viewers receive. Those are different things: each meeting app captures the screen in its own way. The only real proof is to look at your shared screen from a second device.

| Status | Meaning |
|---|---|
| **Protected** (green) | Windows accepted `WDA_EXCLUDEFROMCAPTURE` and reports it active. Desktop sharing through standard Windows capture should not include the window. |
| **Masked** (amber) | Windows 10 before version 2004: captures show a blank box where the teleprompter is. |
| **Limited** (amber) | macOS: protection was requested, but on macOS 15 and later many capture methods ignore it. |
| **Visible** (red) | Protection is off, or the OS refused it. The window **will** appear if you share your whole screen. |
| **Preview** (grey) | Not running in the desktop app (development preview). |

While the teleprompter is visible, Undercue re-checks protection every 4 seconds and puts it back if it has been lost. It also re-checks it after the window moves to a display with a different scale, and before every show. If it had to restore protection, a notice says so.

Also every 4 seconds while Undercue runs, and after the PC wakes from sleep:

- **Hotkeys:** if another app had taken the hide/show or click-through hotkey, Undercue tries again until it gets it. After waking, both are registered afresh. This works while the teleprompter is hidden too.
- **On top:** if Windows has dropped always-on-top, the teleprompter is put back above other windows, without taking the keyboard.
- **On screen:** if the monitor it was on has gone and nothing of it is showing, it moves back to a connected one within about 12 seconds, and a notice says so. The wait gives a docked monitor time to come back after sleep. A window you are dragging, or have parked at a screen edge, is left alone.

**Safest setup on every system:** share only the application window you are demonstrating, not your whole screen.

## Known operating-system limitations

**Windows 10 version 2004 and later, and Windows 11**
- Exclusion applies to captures made through the standard Windows capture paths (Desktop Duplication, Windows Graphics Capture, `PrintWindow`/`BitBlt`). Teams, Zoom, Meet in Chrome or Edge, and Webex normally use these, but **this has not yet been verified in a real meeting** (see the test matrix).
- A camera pointed at the screen, a capture card, or a remote-desktop session to this PC can still show the window.
- Zoom's "Advanced capture without window filtering" mode has been reported to behave differently from its default modes. Test the mode you use.
- Some security and proctoring tools are designed to detect or override display affinity.

**Windows 10 before version 2004:** only masking is available, so viewers may see a blank box.

**macOS** (not packaged or tested yet)
- Undercue uses the standard `NSWindow` sharing setting (`sharingType = none`) through Tauri.
- Apple has stated there is currently no public API that prevents a window from being captured by ScreenCaptureKit, which macOS 15+ meeting apps use. Expect the teleprompter to be **visible** to viewers in most macOS sharing scenarios.
- Undercue uses no private APIs or workarounds.

**Linux:** no capture protection (shown as Preview/Visible).

## Manual test matrix

These need real hardware, real meetings, and a second device to watch the remote view. Record **Pass**, **Fail** or **N/A** with the app versions you used. Undercue's own status chip is the "local" column. The "remote" column is what a participant actually sees.

| # | Scenario | Windows 11 | Windows 10 (2004+) | macOS 15+ |
|---|---|---|---|---|
| 1 | Teams desktop: share **entire screen**: teleprompter absent in the remote view | | | |
| 2 | Teams desktop: share **one window** (not Undercue): absent | | | |
| 3 | Zoom: share screen (default capture mode): absent | | | |
| 4 | Zoom: Advanced → each "screen capture mode": absent | | | |
| 5 | Google Meet in Chrome: entire screen: absent | | | |
| 6 | Google Meet in Edge: entire screen: absent | | | |
| 7 | Webex: entire screen: absent | | | |
| 7b | Discord desktop: entire screen: absent | Pass (one call, reported by the other people in it) | | |
| 8 | Windows Snipping Tool / PrtScn screenshot: absent | Seen by the owner: it disappears when a screenshot starts | | |
| 9 | Teams or Zoom **recording** of a shared screen: absent | | | |
| 10 | Status chip says Protected, and the Settings detail shows no error code | | | |
| 11 | Panic hotkey with Teams focused: hides instantly, shows again, script back | | | |
| 12 | Panic hotkey while the prompter page is busy (e.g. right after opening voice following) | | | |
| 13 | Take the panic hotkey in another app first: Undercue warns, main-window buttons work | | | |
| 14 | Click-through on: clicks reach the Teams window behind; Ctrl+Alt+T turns it off | | | |
| 15 | Webcam presets Left/Centre/Right on a laptop screen and on an external monitor | | | |
| 16 | Two monitors with different scaling (100% / 150%): move Undercue between them, protection stays Protected | | | |
| 17 | Disconnect the monitor Undercue was on, reopen Meeting Mode: it appears on the main display | | | |
| 18 | Resolutions 1366×768, 1920×1080, 2560×1440, 4K at 150–200% | | | |
| 19 | Restart Undercue: Meeting Mode reopens at the same place and size | | | |
| 20 | Sleep and wake with Meeting Mode open: still on top, still Protected, hotkeys still work | | | |
| 21 | Voice following with a laptop mic, a USB headset and a Bluetooth headset (choose each in ⚙) | | | |
| 22 | Voice following with Teams and Zoom using the same microphone at the same time | | | |
| 23 | Voice following with background noise (fan, café audio) and different speakers/accents | | | |
| 24 | Switch Full / Prompts / Keys while voice following: place is kept | | | |
| 24b | Unplug the headset during voice following, then during auto-scroll with "pause when I stop talking": the message appears, the place is kept, and it carries on when asked. Try it with that headset chosen, and with System default | | | |
| 25 | Resize and move the window during a meeting: stays readable, layout remembered | | | |

Report every failure with the meeting app's version, the Windows build (`winver`), the sharing option used, and a photo of the remote screen.
