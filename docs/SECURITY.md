# Security and privacy

This document is written so that you or your IT/security team can check what Undercue does. Undercue has **not** been independently audited, security-tested or approved by any organisation. Please do not treat it as enterprise-approved until your IT team has reviewed it.

## Summary

| Question | Answer |
|---|---|
| Network connections | **None to the internet.** Exception: if you turn on the optional AI assistant in *Local model* mode, the native side connects to a model server on **your own computer only** (`127.0.0.1` / `localhost`), using an HTTP client compiled without TLS and with proxies disabled. Otherwise there are **no connections at all**. The app's windows are kept off the network in three ways: the Content-Security-Policy blocks requests to other addresses (`connect-src 'self' ipc:`), the built-in browser (WebView2) is started with settings meant to leave it no route out, not even to other programs on this computer (`additionalBrowserArgs` in `src-tauri/tauri.conf.json`), and a window can't be moved to anything but Undercue's own pages (`src-tauri/src/navigation.rs`). The installer does not download WebView2. |
| AI or cloud services | None by default. Making a script from a file is rule-based. The optional AI assistant uses a model on your own machine (Ollama) or a copy-prompt workflow, and never contacts a cloud service itself. Ollama's own cloud models, which would pass your text on to Ollama's servers, are refused when their name or Ollama's own description identifies them ([how](AI_ASSISTANT.md#ollamas-cloud-models-are-refused)). What the AI server on your computer does with the text is up to that program. Optional speech recognition runs locally (Vosk, bundled). |
| Telemetry, analytics, ads, tracking | None. |
| Microphone | **Only for two optional features, both off until you switch them on:** voice following, and auto-scroll's *pause when I stop talking* (volume only, no recognition). Audio is processed in memory on this computer and never recorded, stored or sent. Voice following saves one number from it: your speaking pace in words a minute. Microphone access is granted to the teleprompter window only. See [VOICE.md](VOICE.md). |
| Camera, location, screen recording | Never used. These web permissions are always denied (`on_permission_request` in `src-tauri/src/lib.rs`). |
| Keyboard | Only the hotkeys listed in Settings are registered with Windows (`RegisterHotKey` via the global-shortcut plugin), and only while the teleprompter is open. The two safety hotkeys (panic hide/show, click-through) are registered by Undercue's native code as soon as the main window has loaded, and stay registered while Undercue is running, so the presenter can always hide the script or get the mouse back. Undercue receives an event when one of *those* combinations is pressed. It cannot see any other keystrokes. The other global hotkeys can be turned off. They are registered by the same native code when the teleprompter asks, and it refuses any that match a safety hotkey, or that have no Ctrl, Alt or Windows key and so could block normal typing. **Quick answers** is the one feature that moves the keyboard to Undercue. The teleprompter can ask for it (`borrow_keyboard`) only while it is visible and within 2 seconds of one of its own hotkeys being pressed. It then receives what you type, like any window you click on, until you choose a line, press Esc or click elsewhere. The search text is not saved. The keyboard goes back to the window that had it (`return_keyboard`). |
| Files | Undercue reads only the PDF, Word, PowerPoint, text or Markdown file you choose in the file picker or drag into the window. It writes only inside its own data folder. |
| Administrator rights | Not needed (per-user installer). |
| Background processes / start-up | None. Closing the main window quits the app, including a hidden teleprompter. While Undercue is running it shows an icon in the system tray, as a fallback for hiding the script and turning off click-through; the icon is not a background mode and goes away when Undercue quits (Windows creates a small invisible window for it, listed as `tray_icon_app`). Undercue does not start with Windows. Only one copy runs at a time: opening Undercue again brings the running copy forward and the new launch exits. This uses a named mutex and a small invisible window that receives a message from the second launch (`WM_COPYDATA`); accessibility tools list it as `io.github.ryancollins1992.undercue-siw`. The new launch's command-line arguments are ignored. File reads and saves run on background threads inside the same process, so a large PDF never blocks the windows or the safety hotkeys; writes still happen one at a time. One more thread inside the process wakes every 4 seconds to check the safety hotkeys and always-on-top; it ends when Undercue quits. |
| Microsoft Teams | Not accessed. Undercue does not read meetings, messages, audio, video or accounts. |
| Remote code | None. All code ships in the installer. Nothing is downloaded or evaluated at runtime (`isEvalSupported: false` for pdf.js; the CSP has no `unsafe-eval`). |

## Data storage

All data is in `%LOCALAPPDATA%\io.github.ryancollins1992.undercue\` (local, not roaming):

```
prefs.json               theme, teleprompter settings, window positions, shortcuts, progress per script
prefs.json.bak           the previous settings, kept before each change
prefs.damaged.json       only if a damaged settings file was found: a copy of it, kept for inspection
demos\<id>\demo.json     presenter script and section structure (your edits)
demos\<id>\demo.json.bak      a recent good version of the script, kept at each save
demos\<id>\versions\       up to ten earlier versions of the script, so words you removed can still be here until you delete the script
demos\<id>\demo.damaged.json  only if a damaged script was found: a copy of the last one, kept for inspection
demos\<id>\source.pdf    exact copy of the imported file (never modified): source.pdf, source.docx, source.pptx, source.txt or source.md
ai-log.jsonl             only if you used the AI assistant: timings and results, and the text sent and received if you turned that on
ai-log.1.jsonl           the previous part of that log, kept when it passes 2 MB
EBWebView\               WebView2's own files (created by Windows' web runtime), including the unpacked speech model once voice following has been used
```

The Rust storage layer (`src-tauri/src/storage.rs`) only accepts demonstration ids made of letters, digits and `-`. A crafted id cannot reach files outside this folder, and a unit test covers this. Writes go to a temporary file first and are then renamed, so a crash cannot leave a half-written file. Every file read is validated and repaired (`validateDemo` in `src/model.ts`) before use. Settings changes are sent as a JSON merge patch (only what changed) and applied to the saved settings under a lock, so the two windows never undo each other's changes. If `prefs.json` is damaged, Undercue keeps a copy as `prefs.damaged.json`, puts back `prefs.json.bak` (or the defaults if there is no good copy), and tells you. A damaged or missing `demo.json` is handled the same way: a damaged file is kept as `demo.damaged.json`, `demo.json.bak` is put back, and you are told. If there is no good copy, or another program is blocking the file, nothing is changed and you are told which folder it is in. If the good copy opens but can't be put back (for example, the disk is full), you are told that too. A script gets its first backup the next time it is saved, so one last saved by an older version has none until then. The backup is in the same folder as the script, so it does not protect against losing the disk. Deleting a script deletes its backup first and the script last, so if another program blocks the delete, the script stays in the library to delete again (its backup and original file may already be gone).

Data is **not encrypted** at rest. It is protected by your Windows account and any disk encryption (e.g. BitLocker) on the laptop. Do not import files your company would not allow on that laptop.

## Permissions (Tauri capabilities)

Tauri grants each window only the permissions listed in `src-tauri/capabilities/`, and refuses everything else before it runs. That includes Undercue's own Rust commands. The teleprompter can't list, save or delete scripts, read or store PDFs, or use the AI gateway. It can read any script whose id it knows, and read and change the settings. A Rust test tries every command from each window. Both windows load only Undercue's bundled code.

This limits what a fault in the teleprompter page could do, but doesn't remove every risk:

- The settings file is shared. The teleprompter can change any setting, including the AI address (which must still be on this computer), and the file contains the ids of scripts already presented.
- Tauri's own functions aren't limited to the window that calls them. The teleprompter is granted only the ones its page uses, which leaves out the tray icon, menus, creating or destroying windows and registering or releasing hotkeys. It still needs to close and move windows, so a fault in the page could close the main window, which quits Undercue, or move it off the screen.
- The teleprompter chooses its own hotkeys, such as next section, and Undercue's native code registers them. A fault in the page can't release or take over a safety hotkey that way, but it could ask for a combination that other programs use. It could still change a safety hotkey by changing the shared settings; the main window and the tray menu would still hide the script.
- The settings that keep the built-in browser off the network were checked on Windows with 15 ways of sending data out, using WebView2 159 ([TESTING.md](TESTING.md)). They depend on WebView2 continuing to honour them: a version that doesn't know the WebRTC setting would ignore it. They don't apply on macOS or Linux, or when running from source with `tauri dev`.
- The windows trust each other's messages. A fault in the teleprompter page could make the main window show the wrong safety status.

- **main window:** default core permissions, listing monitors, show/hide/close and always-on-top, and window events.
- **teleprompter window:** dragging, resizing, position/size, always-on-top, show/close, monitor list (including primary and current monitor, for Meeting Mode placement), and window events.
- **App commands added for Meeting Mode** (`src-tauri/src/safety.rs`, `capture.rs`): hide/show the teleprompter, switch click-through on/off (refused unless its hotkey is registered), register the two safety hotkeys, register the teleprompter's own hotkeys (never the same keys as a safety hotkey), and read/re-apply capture protection. They act only on Undercue's own teleprompter window.
- **AI gateway** (`src-tauri/src/ai.rs`): `ai_models`, `ai_chat` (loopback addresses only, and redirects are refused; both checked by Rust tests), `ai_log` (local log, no text unless you opt in).
- **opening the teleprompter** (`src-tauri/src/navigation.rs`): `open_prompter`, for the main window only. No page can create a window itself.
- **custom commands** (Rust): `list_demos`, `load_demo`, `save_demo`, `delete_demo`, `save_source_file`, `read_source_file`, `copy_source_file`, `load_prefs`, `update_prefs`, `data_dir`, `set_capture_exclusion`.

No file-system, shell, HTTP, opener, updater or clipboard plugins are included. The single-instance plugin has no JavaScript API and needs no capability.

**Web permissions** (`on_permission_request`): microphone is allowed for the `prompter` window only; everything else (camera, location, notifications, clipboard read, sensors, MIDI, file system access…) is denied for every window.

## Handling untrusted files

- Text from a PDF, Word, PowerPoint, text or Markdown file is **data, never instructions**. It is HTML-escaped when the script is generated. All stored script HTML goes through an allow-list sanitiser (`src/lib/sanitize.ts`) before display: only formatting tags, no attributes, links, images, scripts or styles.
- pdf.js runs with JavaScript evaluation off and XFA disabled. PDF links, forms and embedded JavaScript are ignored.
- HTML in a text or Markdown file is shown as text, never used. Link addresses and images are dropped, so nothing in the file can load anything.
- From a Word document, Undercue unpacks only the main text, styles, lists and the lists of links between them, in memory. Each part may be at most 20 MB, and a file that lists the same part twice is refused, which stops a "zip bomb". Links to anything outside the file are never followed. Images, macros and embedded files are never opened. A file that brings its own XML definitions, or has tables or text boxes nested more than 100 deep, is refused.
- A PowerPoint presentation is read in the same way: only the list of slides, the slides, their speaker notes and the links between them are unpacked, at most 60 MB of slides and 60 MB of notes.
- A strict CSP is set in `src-tauri/tauri.conf.json`. `'wasm-unsafe-eval'` is allowed only so the bundled OCR and speech WebAssembly can run. `'unsafe-inline'` is allowed for styles only. The speech engine's worker (`/vendor/vosk/vosk-worker.js`, extracted from vosk-browser at build time) uses Emscripten's `new Function` internally. It runs as a separate worker served from the app's own files, so the windows themselves keep a policy without `unsafe-eval`.
- Very large inputs are rejected (PDF > 200 MB, Word document > 50 MB, PowerPoint presentation > 200 MB, text or Markdown file > 2 MB, script file > 20 MB). The native side checks that a PDF, Word document or PowerPoint presentation starts like one, that a text file isn't a program or other binary file, and chooses the stored file's name itself.

## AI assistant safeguards

- Off by default. Nothing is changed without your approval, and every change can be undone.
- Text from your file is sent as escaped data inside `<SOURCE>` tags. Lines that look like instructions to an AI are flagged before sending, and any suggestion that repeats them is marked.
- Replies must match a JSON schema. Invalid or cut-off replies are retried once, then discarded, leaving your text untouched.
- A code-based fact check marks numbers, names and technical terms that aren't in your notes.

## Known limitations

- **Screen-capture exclusion is best-effort** and was not tested in Teams. See [SCREEN_SHARING.md](SCREEN_SHARING.md).
- The installer is unsigned. SmartScreen will warn until it is signed with a company certificate.
- Third-party libraries contain URLs that are never used at runtime. For example, tesseract.js has a default CDN path that Undercue overrides with bundled files, and the CSP would block it anyway. You can confirm the app is offline with the network check in [BUILD_AND_INSTALL.md](BUILD_AND_INSTALL.md).
- PDF parsing uses pdf.js (Mozilla's PDF reader). Like any parser it could contain undiscovered bugs. Only import PDFs from sources you trust, and keep Undercue updated by rebuilding with patched dependencies (`npm audit`, `cargo audit`).
- Global hotkeys are system-wide while the teleprompter is open, so the same combination will not reach other apps during that time.
- The speech model is downloaded at **build** time from alphacephei.com (the Vosk project) and checked against the SHA-256 committed in `scripts/vosk-model.sha256` (confirmed against two independent mirrors). The app never downloads it.
- vosk-browser 0.0.8 (last released 2022) bundles an old `uuid` library that `npm audit` reports (GHSA-w5hq-g745-h8pq, moderate). The advisory concerns `uuid` v3/v5/v6 with a caller-supplied buffer. vosk-browser only calls `v4()`, so Undercue is not affected, but the warning will appear in audits.
- Data at rest is not encrypted by Undercue.
