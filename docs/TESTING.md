# Testing

## Automated tests

GitHub runs the type check, `npm test`, the Rust lint, the Rust tests and the Windows end-to-end tests for every pull request (`.github/workflows/checks.yml`). It also looks for high-severity vulnerabilities in the npm packages and for secrets in the whole Git history. The Linux end-to-end tests, the AI evaluation and the checks on a real desktop are not part of it.

| Suite | Command | What it covers |
|---|---|---|
| PDF conversion (unit) | `npm test` | Four sample PDFs in `tests/fixtures` (regenerate with `python scripts/make-fixtures.py`): <br>• **3 sections**, prose style: intro/main/conclusion detection; script vs actions vs reminders vs transition; "Explain that…" rewording; TBC flag <br>• **7 sections**, same-size bold headings: adapts to 7; "Say:" labels; image flagged once; "Figure 1" reference kept <br>• **no headings**: falls back to one section per page and says so; repeated body lines are not mistaken for page headers <br>• **scanned** (image only): reports the unreadable page instead of inventing content <br>• heading parsing (durations, optional, trailing instructions), section-type rules <br>• **repeat imports** give identical structure |
| Text and Markdown import (unit) | `npm test` | Three sample files in `tests/fixtures`: a plain speech keeps every word, in order; headings, gaps and divider lines make sections; a Markdown plan with "Say:" lines is sorted like a PDF, but one line such as "Script: Jane Smith" doesn't make a talk a plan; HTML, links and images from the file never reach the script as HTML; the same file always gives the same script; UTF-8, UTF-16 and older Windows text; binary, empty and oversized files are refused; a damaged file can't hang the app |
| Word import (unit) | `npm test` | Two sample documents in `tests/fixtures`, made by `python scripts/make-docx-fixtures.py`, and many small ones built in the test: headings through styles in any language, bold lines as headings, bold and italic, list numbers as Word shows them, tables, symbols, text boxes, form fields, tracked changes, hidden text. An ordinary table never turns a talk into a plan. A zip bomb, another kind of zip, a damaged file and an XML "entity bomb" are refused; an image on a website is counted, never fetched. No document saved by Word itself is included, but the importer was run by hand on six of them (see PLAN.md, Stage 12) |
| PowerPoint import (unit) | `npm test` | A sample presentation in `tests/fixtures`, made by `python scripts/make-pptx-fixtures.py`, and many small ones built in the test: slides in the order they are shown, speaker notes kept as written, slide text and tables in key points, numbered lists, hidden slides, slides without notes, images counted but never fetched. Damaged, oversized and crafted files are refused or read quickly. No presentation saved by PowerPoint itself is included, but the importer was run by hand on 77 of them (see PLAN.md, Stage 13) |
| Original files (Rust) | `cargo test` | Each script keeps one original (PDF, Word, PowerPoint, text or Markdown) byte for byte, a refused file leaves the old one in place, and duplicate and delete cover all of them |
| Data validation | `npm test` | Damaged or unsafe demonstration files are rejected or repaired; preferences merge with defaults |
| Merging sections (unit) | `npm test` | Every field of both sections is kept; the first transition goes between the two scripts, or the key points if there are no scripts; the second title is kept even without a script; planned minutes add up. Also checked in the real app on Windows |
| Speech-model checksum (unit) | `npm test` | Every model archive, downloaded or local, must match the pinned SHA-256; a bundled model that no longer matches its stamp is rebuilt; `CUE_REQUIRE_VOICE=1` refuses a missing or unverified model; on Windows the build always uses Windows' own `tar.exe` |
| Real demo plan | `CUE_SAMPLE_PDF=path/to/demo-plan.pdf npm test` | Imports a real plan end-to-end (the PDF is not included in the repository) |
| Voice following (unit) | `npm test` | Straight reading to the end of a section; misheard words; ad-libbing does not move the position; a few common words do not cause jumps; a skipped sentence is followed; going back to re-read needs clear evidence; tokenizer handles compound words and numbers |
| Pause when silent (unit) | `npm test` | Speech is detected above background noise; short gaps between words don't pause; a click or cough doesn't start scrolling; a constant fan or air-con is learned as background |
| Losing the microphone (unit) | `npm test` | With a stand-in microphone: unplugging it stops listening, releases the sound and says so, even while the speech model loads; stopping on purpose shows nothing; an old microphone can't affect a new session; and stopping while it is still opening, or restarting quickly, never leaves a microphone on |
| AI assistant (unit, fake model) | `npm test` | Source extraction; prompt template and escaping; validator (code fences, prose, broken JSON, wrong shape); fact check (invented numbers and names, dropped facts, fake citations); retry, then safe default; cut-off replies; connection errors; injection guardrail including a benign control |
| Local AI models only (Rust, fake Ollama) | `cargo test --manifest-path src-tauri/Cargo.toml` | Ollama's cloud models are recognised by name, left out of the list and refused before anything is sent; one saved under another name is refused after asking where it runs, without sending the script; nothing is sent when that answer is cut off or too large; ordinary local models still work, also with servers that don't have that question. Not yet checked with a real Ollama |
| AI evaluation (real local model) | `CUE_EVAL_URL=… npm run eval:ai` | Golden set with attack cases and a benign control; saves results for comparison |
| AI end-to-end (real app + fake local server) | `tests/e2e/e2e_ai.py` | Request goes only to 127.0.0.1 with a JSON schema and a low temperature; invented claim flagged red and cleared by editing; applied only on approval; Undo; Discard; log has no text |
| Meeting Mode (unit) | `npm test` | Smart prompts and keywords use only script words, in order (filler removed, long sentences cut at a pause, names and numbers kept); webcam placement on high-DPI, negative-coordinate and small monitors |
| Voice-following benchmark | `npx vitest run tests/voice-bench.test.ts --silent=false` | Simulated presenters: clean read, 15% misheard + 8% dropped words, skipped sentence, aside then resume (reports Off script), interruption containing script words, repeated phrases, re-reading, jumping ahead; prints a table (final position, lag, words ahead of the speaker, backward jumps) |
| Rust | `cargo test --manifest-path src-tauri/Cargo.toml` | Script ids cannot escape the data folder; the AI gateway accepts loopback http addresses only, and refuses a redirect without contacting the address it points to; saving replaces a file whole and leaves no temporary files, even when it fails; eight threads saving the same file at once leave one writer's complete content; the library skips folders with bad names |
| Damaged scripts (Rust) | `cargo test --manifest-path src-tauri/Cargo.toml` | Every script has a backup from its first save, and a damaged file never replaces it; a cut-short, empty, zero-filled or wrong-shaped file is copied aside and replaced by the backup; a file that disappeared comes back; without a good backup, or when the file can't be read, nothing is changed and the library reports it; a repair does not replace a damaged file until a copy of it is kept; a repair is reported once, and never undoes a save made at the same moment; a deleted script never comes back, even after a blocked delete |
| Damaged scripts (unit) | `npm test` | The message names a restored script, does not claim a repair that failed, says where one that can't be opened is, and is shown once while the problem lasts |
| Commands per window (Rust) | `cargo test --manifest-path src-tauri/Cargo.toml` | With the app's real permissions, every command is tried from the main window, the teleprompter and an unknown window: each can call only its own, so the teleprompter can't save, delete or list scripts or reach the AI. A new command fails the test until someone decides which window may use it |
| Teleprompter's built-in permissions | `npm test` and `cargo test --manifest-path src-tauri/Cargo.toml` | Following every file the page loads, the teleprompter is granted exactly the window functions it calls, plus events; with the app's real permissions it is refused the tray icon, menus, hiding or destroying windows, creating windows, and registering, releasing or clearing hotkeys |
| Keyboard focus (Rust) | `cargo test --manifest-path src-tauri/Cargo.toml` | After showing the teleprompter or switching click-through, the focus goes back only when the teleprompter took it from another program's window; never when the presenter was in Undercue, nothing changed, or another window came to the front |
| Tray menu (Rust) | `cargo test --manifest-path src-tauri/Cargo.toml` | Each tray menu item runs its own action (hide/show, turn off click-through, open Undercue, quit); unknown or slightly different ids do nothing; ids and actions are unique and every action is offered; the two safety items come first and Quit is last |
| Monitors and scaling (unit) | `npm test` | A fake desktop that rescales windows like Windows does: a saved place on a monitor with another scale keeps its size, both ways; Meeting Mode opens at the right size at 150%; an unplugged monitor sends the window to the main display; a window is brought back only after three checks in the same place with nothing showing, never while dragged, minimised, parked at a screen edge, or if its monitor returns in time; it always ends up on screen, even if no place was ever saved |
| Hover hints (unit) | `npm test` | Every button that is only an icon has a name and an explanation; buttons with an icon and words have a hint, except menu and list entries; the teleprompter never uses the browser's own hints; a hint stays inside the window, going above the control when there is no room below |
| Settings controls | `npm test` | No tick box or list in Settings or the teleprompter's panels reads its new value after the change has been handed over for saving, which would save the old one |
| Windows stay offline | `npm test` and `cargo test --manifest-path src-tauri/Cargo.toml` | Both windows have the settings that cut the built-in browser off from every network, and the same ones; a window may move only to Undercue's own pages; no page can create a window; the teleprompter opens only on a valid script id |
| Safety checks (Rust) | `cargo test --manifest-path src-tauri/Cargo.toml` | A working hotkey is left alone; one another app had taken is retried until it works; after waking, both are released and registered afresh; a long gap between checks counts as waking; the window is raised only if it is showing and has lost always-on-top or the PC just woke; the teleprompter's own hotkeys never include the keys of a safety hotkey (even one another app has taken, or written another way), a repeat, or a key without Ctrl, Alt or Win |
| Capture-status decisions (Rust) | `cargo test --manifest-path src-tauri/Cargo.toml` | Every combination of wanted/not wanted, current status and result: protection is applied again only when it is wanted and the status is "off" or "failed"; "Protected", "Masked", "Limited" and "Unsupported" are left alone; a notice is raised only when the status actually changed. On Windows, each display-affinity value maps to the right status and "Protected" carries no error code |
| Settings changes (Rust) | `cargo test --manifest-path src-tauri/Cargo.toml` | JSON merge patch matches every RFC 7396 example; two threads changing different settings 50 times each keep every last change; the previous settings are kept as a backup; a damaged file is copied aside and replaced by the backup, or by the defaults when there is none (including a file that is valid JSON but not an object); a missing file is not an error |
| Settings changes (unit) | `npm test` | Only the settings that changed are sent; removed keys are sent as null and arrays whole; two windows changing settings at the same time keep both changes; one window's changes apply in order; nothing is written when nothing changed |
| Reading time (unit) | `npm test` | Words to say are counted without action cues; estimates and rounding; planned minutes with estimates filling the gaps; ahead and behind with half a minute of slack; time-short and over; pace measured from voice following ignores long pauses, skips, going back and wobbles, and is saved only when clearly different; starting part-way and going back; a damaged pace setting is repaired |
| Previous versions (Rust) | `cargo test --manifest-path src-tauri/Cargo.toml` | One is kept before editing starts, then every ten minutes, or at once when asked, with an error if it can't; a save that changes nothing keeps nothing; at most ten, always with the first, and a busy day doesn't push out most earlier ones; a clock set back; damaged versions are skipped; a script and backup that are both damaged or missing are repaired from the latest version; deleting a script deletes them; a version that can't be kept doesn't stop an ordinary save |
| Storage order (unit) | `npm test` | Each window's file calls finish in the order they were made, one at a time, even when an earlier call is slower; a failed call doesn't block the next; separate windows don't wait for each other |
| End-to-end on Windows (real app) | `npm run e2e:build`, then `npm run e2e` | Meeting Mode opens on the right script and Windows keeps the window out of screen capture; next section by button and hotkey, with the place saved; panic hide and return; click-through; hover hints; refused commands; a second copy leaves; closing the main window quits. Three Settings tick boxes are saved, and the screen capture one is acted on. PDF import and an edit. A Markdown file, a Word document and a PowerPoint presentation are imported, stored unchanged and presented. An edit, a deleted section and a rebuilt script are brought back from Previous versions; with no way to keep a copy, rebuilding stops and deleting asks again. Reading time in the editor, ahead or behind, the time-short and over colours, and the pause. A settings file that gives another action the panic hotkey. 15 ways of sending data out, from both windows, to listeners on this PC: none may arrive |
| End-to-end on Linux (real app) | see `tests/e2e/e2e.py` | Drives the compiled desktop app through WebDriver (Linux): import → files on disk → PDF stored byte-for-byte → edit auto-saves → teleprompter window opens → Next → progress saved → compact mode → app restart keeps the library → duplicate → delete with confirmation |

## Results on Windows 11 (first Windows build)

Windows 11 Pro 26H2 (build 26300), Node 24, Rust stable (MSVC), Visual Studio Build Tools 2026, WebView2 159.

- `npm ci`, `npm test` (71 passed, 1 skipped), `cargo test --locked` (2 passed) and `npx tauri build --debug --no-bundle` all passed.
- The Windows-only capture and safety code (`capture.rs`, `safety.rs`) compiled for the first time, with no warnings.
- The debug app started and opened no network connections while idle.
- Keyboard focus (before Stage 6): with a stand-in meeting window focused, the panic hotkey hid and showed the teleprompter and the stand-in kept the focus (3 of 4 runs; the other was disturbed by other activity on the PC). Windows' focus-theft protection prevented it here, but the window library shows windows in a way that can take focus when that protection doesn't apply, so Stage 6 hands the focus back. After Stage 6, Hide/Show from the main window worked through repeated rounds. Checklist #28 (holding Space to unmute in Teams) still needs a real meeting.
- Meeting Mode (Stage 5 build): after more than 10 seconds of status checks, Windows reported the teleprompter's display affinity as `0x11` (`WDA_EXCLUDEFROMCAPTURE`), the privacy panel showed the "Protected" text with no error code, and no "protection dropped" notice appeared. `PrintWindow` returned a black image of the teleprompter and a screen grab of its area showed the windows behind it. This is what Windows applies to those capture methods, not a check of a meeting app's remote view.
- Not yet run on Windows: the Linux WebDriver tests (Windows now has its own, below), and any real Teams, Zoom, Meet or Webex test. See the checklist in [PLAN.md](PLAN.md).

## Results from the tray and safety test session (Stage 7 build)

Windows 11 Pro 26H2 (build 26300), debug build of `feat/tray-fallback`. Test scripts sent real key presses and mouse clicks, and read the results from Windows (window visibility and styles, the foreground window, UI Automation and the app's data folder).

- **Large PDF and the panic hotkey (checklist #34):** with Meeting Mode open, a 100 MB PDF was imported through the file picker while Ctrl+Alt+H was pressed every 0.4 seconds. Each hide or show took 190–250 ms during the import, the same as with nothing running (200–230 ms). The import finished in about 2 seconds.
- **Keyboard stays with the meeting app (checklist #28, partly):** with a stand-in meeting window focused, 3 rounds of Ctrl+Alt+H twice and Ctrl+Alt+T twice. The stand-in stayed in front every time, and everything typed afterwards, including Space, went into it. Holding Space to unmute in real Teams is not tested.
- **Tray (checklist #27, without Teams):** **Hide or show the teleprompter** hid and showed it; **Turn off click-through** cleared click-through turned on with Ctrl+Alt+T (the main window's bar agreed); **Open Undercue** restored a minimised main window and brought it to the front; **Quit Undercue** closed the app with exit code 0 and the icon left the tray. No tray action minimised the main window. The menu has the separator above Quit.
- **Tray from the keyboard:** Win + B selected the hidden-icons arrow; Enter opened the hidden icons with Undercue selected; Enter opened its menu; Down and Enter chose **Hide or show the teleprompter**. Worked twice, both ways.
- Not tested: any of this with Teams full-screen, and the remote view of a real screen share.

## Results from the sleep and display test (Stage 8 build)

Windows 11 Pro 26H2, debug build, two monitors at the same scale. The test moved Undercue's window with Windows calls and paused its process for 13 seconds to imitate sleep.

- **Hotkey taken by another program:** Ctrl+Alt+H was picked up 3.9 seconds after the other program let go of it.
- **Always-on-top removed:** put back after 1.5 seconds; the focus did not change.
- **Moved off every screen:** back under the webcam after 8.5 seconds.
- **Imitated sleep:** raised above another always-on-top window as soon as it resumed, and both hotkeys were registered.
- Not tested: real sleep (#20), really unplugging a monitor (#17), monitors at different scales (#16, simulated in unit tests only), and whether 8–12 seconds is long enough for a docked monitor to come back.

## Results from the per-window command test (Stage 9 build)

Windows 11 Pro 26H2, debug build with its own data folder. The pages were driven through WebView2's debugging port, without simulated mouse or keyboard input.

- **Normal use:** the library, Meeting Mode, Next, saved progress, hiding and showing the teleprompter, duplicating a script and Settings all worked, with no refused calls.
- **From the teleprompter page:** all 11 commands it isn't allowed were refused, including deleting and overwriting the open script, which was unchanged on disk.
- **From the main window:** reading the capture status, which only the teleprompter needs, was refused.
- **After removing the teleprompter's unused built-in permissions:** the run was repeated. Meeting Mode and the normal teleprompter opened and closed by their own buttons, a new size was remembered, both displays were listed, and both safety hotkeys were held. Removing the tray icon, hiding or destroying the main window and clearing all hotkeys were refused. Dragging or double-clicking the header and dragging the corner grip need a real mouse and were not tested.
- **Same keys for "next section" and the panic hotkey** (possible only by editing the settings file; Settings refuses it): before the fix, the teleprompter took the key over, so pressing it moved to the next section and the script stayed on screen. After it, the key hides the script and the teleprompter says "next section" isn't available. The next-section hotkey worked with normal settings. When the panic hotkey was moved onto it, the panic hotkey won, and next section came back when it was moved away. The teleprompter's hotkeys were released when the global hotkeys setting was turned off (by changing the saved setting) and when Meeting Mode ended. Key presses were imitated by sending Windows' hotkey message to Undercue. The teleprompter's own hotkeys after waking were not tested.
- Not tested: importing a PDF, editing in the real app, a real AI model, and a release build. The Rust test covers the permissions these need.

## Results from the hover hints test

The real app was run with its own empty data folder, and the mouse was imitated inside each page, not on the desktop.

- **Icon buttons:** each one in view showed its name and explanation inside the window, in Meeting Mode, the full and compact teleprompter, the library, Settings and the editor, including buttons that were greyed out. A few were missed in single passes when the real mouse crossed the window.
- **Staying put:** a hint on the progress bar stays steady while the timer runs, and goes away after 10 seconds.
- **Panic hide:** the hint was removed with the script.
- Not tested: the icons in the AI assistant window, keyboard focus, and whether the hint is left out of a real screen share.

## Results from the tick-box fix

Before the fix, the tick boxes tried in Settings kept their old value. Afterwards, in the real app with its own empty data folder and clicks made inside the page:

- **Settings:** each tick box changed, stayed changed and could be changed back. Turning "Hide the teleprompter from screen capture" off and on switched Windows' setting on the teleprompter window off and on. Turning hotkeys for other apps off and on released the next-section hotkey and took it back.
- **Teleprompter panels:** the tick boxes in Meeting layout and Display settings changed and could be changed back.
- **AI model name:** typing a name quickly kept every letter and saved it. With a stand-in AI server, Check chose an installed model, picking another from the list was saved, and the box still showed the saved model after the server had gone.
- Not tested: a real AI model.

## Results from the reading time test

- **Real app on Windows 11:** section and whole-talk estimates in the editor; On time and ahead; the time-short and over colours; pausing; reopening part-way; going back and restarting; and an open teleprompter keeping its pace when Settings changes all passed.
- Not tested: measuring pace from a real voice (unit tests use made-up positions).

## Results from the previous versions test

- **Real app on Windows 11:** an edit kept the version before it; restoring removed the edit; restoring again brought it back; and a deleted section and a rebuilt script came back. With the versions folder blocked, rebuilding changed nothing and deleting asked again. All passed.
- Not tested in the real app: ten minutes of editing, more than ten versions, and a full disk. Rust tests cover the first two with a made-up clock.

## Results from the quick answers test

- **Real app on Windows 11:** opening with the hotkey, searching, showing the chosen line and returning to the same scroll position; the arrow keys and Esc; lines with a line break or the same words; Meeting Mode, compact and expanded; hiding, moving section, restarting and changing the size or script view with an answer open; auto-scroll waiting; and the keyboard being refused when no hotkey was pressed. All passed.
- **The page's side of the keyboard:** it asks once per search, gives it back when the search closes in any way tried, doesn't ask when there is nothing to search, and says so when it is refused. The replies were made up by the test.
- The tests send Undercue a made-up hotkey message instead of pressing real keys. Not tested: the keyboard moving from a real meeting app to Undercue and back, and voice following waiting while an answer is open and carrying on afterwards.

## Results from the lost microphone test

- **Real app on Windows 11, with a stand-in microphone and speech worker:** in Meeting Mode, compact and expanded, auto-scroll paused and said why, scrolled on without the microphone after Resume, and went back to waiting for speech when the microphone was tried again. Trying again before it was back left the script paused. Voice following kept its place and carried on after a click, even if it was paused when the microphone went. Hiding, or stopping on purpose, showed no message. All passed.
- **While hidden:** Ctrl + Alt + V, and Ctrl + Alt + P with "pause when I stop talking" on, used to turn the microphone on behind a hidden teleprompter. Now they do nothing until it's shown again.
- **By the owner, with a real headset and voice:** voice following listened and followed the script (one try).
- Simulated only: the unplugging itself. Not tested: a real headset being unplugged (USB, Bluetooth, or the Windows default), which is check 24b in [MEETING_MODE.md](MEETING_MODE.md).

## Results from the window size test

- **Real app on Windows 11:** pressing Expand and Collapse again before Windows had resized the window used to save the wrong size for good, so the expanded teleprompter could open at the compact size. Now each keeps its own size, even after five quick changes. The expand hotkey used to shrink Meeting Mode, and now leaves it alone. All passed.
- Not tested: monitors with different scaling.

## Results from the network test

A listener on the same PC recorded whether anything arrived from the real app (WebView2 159.0.4402.78), started with its own empty data folder. Each window tried: fetch, image, beacon, WebSocket, prefetch and preconnect, WebRTC over UDP and over TCP, link ping, `window.open`, a new-tab link, moving a blank window, a form, a download link, and moving the page itself. The main window also tried to create a window at a web address. The finished build was tested three times, with the listener at `localhost`, `127.0.0.1` and `[::1]`.

- **Before:** moving the page, download links, creating a window, WebRTC (UDP and TCP) and, in the teleprompter, preconnect all reached the listener. The rest were blocked.
- **Refusing the move alone** kept the page in place, but the request had already been sent. A `webrtc` rule in the content policy did nothing.
- **After:** nothing reached the listener by any of these routes, and both windows stayed on Undercue's pages.
- **Links that open other programs:** before, the main window's page opened Windows Calculator with a `calculator:` address. After, moving the page, a link and a new tab all failed to open it.
- **Still working:** Meeting Mode and the normal teleprompter opened, closed and reopened with the right size and screen-capture setting; the safety hotkeys worked; the bundled speech model started; and Settings reached a stand-in AI server on this PC. Importing a text PDF and a scanned one (text recognition) worked, and `tauri dev` opened the library.
- Not tested: other computers on a network or the internet, links to other programs from the teleprompter, other WebView2 versions, macOS and Linux.

## End-to-end tests on Windows

`npm run e2e:build` makes a test copy of Undercue and `npm run e2e` tests it in about half a minute. They need Node 22 or later and what a normal build needs, nothing else. GitHub runs them on every pull request.

- **Your scripts are safe.** The test copy has its own data folder, which is emptied before and removed after each run. The tests refuse to start a build that is not the test copy, and stop if the app says it is using any other folder.
- **Close Undercue first.** An open copy holds the hotkeys, and the tests stop and say so. If you stop a run with Ctrl+C, close the test copy yourself.
- **Your mouse and keyboard are not used.** Buttons are clicked inside the page, and hotkeys are sent straight to Undercue's own window. So these tests don't show that Windows delivers a real key press. Windows of the test copy do appear on the screen. A check that your mouse can upset is repeated if you moved it or changed window.
- **Remote control is for the tests only.** They start the app with a WebView2 debugging port open to this PC. Undercue itself never opens one. When the tests run as administrator, as on GitHub, WebView2 (150 and later) ignores the port they ask for, so `checks.yml` sets it as a machine-wide policy on GitHub's temporary machine. On your own PC, run them normally, not as administrator.

Results on Windows 11 Pro 26H2, Node 24, WebView2 159.0.4402.78:

- **All 16 passed** with the tick-box and network fixes in.
- **Before those fixes**, the tick-box and network tests failed, and the rest passed.
- **Broken on purpose**, one at a time: script left on the page after panic hide, capture protection not set, second copy allowed, the teleprompter allowed to delete scripts, a hint that blinks. Each was caught.
- Not tested here: speech, text recognition, the AI assistant, keeping the keyboard focus in another app, several monitors, sleep, installers, and a real screen share.

## Results from a real screen share

- Discord on Windows 11 (build 26300), whole screen shared, Meeting Mode open: **the other people in the call could not see the teleprompter**. Undercue's main window was visible to them, as expected.
- The teleprompter also disappeared from view when a Windows screenshot was started. That fits the same setting, which leaves it out of the picture; whether it came straight back was not recorded.
- Not tested: Teams, Zoom, Google Meet, Webex, recordings, sharing a single window, and hiding and showing the teleprompter during the share.

## Results from the Meeting Mode session

- Unit tests: **71 passed** (1 skipped without `CUE_SAMPLE_PDF`).
- Voice-following benchmark: in all 8 scenarios the position was never ahead of the speaker (0 words), and it ended at most 1 word behind. Before a fix found by this benchmark, an interruption containing script words ("the claim… the policy") pushed it 7 words ahead.
- End-to-end on the real Tauri app (Linux, WebKitGTK, Xvfb): **30/30 passed**. The 13 new checks: control bar in the main window; Meeting Mode opens in the same window; meeting header; smart prompts with the full script hidden for voice following; prompts and keywords contain only script words; script view saved; layout panel (webcam presets, microphone); panic hide blanks the script; main bar shows hidden; Show restores; End closes the window and the bar; reopening registers the hotkeys again without an "in use" warning.
- Voice following in Meeting Mode, Keywords view: Chromium, real Vosk model, app CSP, network blocked, fake microphone playing synthetic speech. The highlighted line moved through all four paragraphs in order, the pace showed 151 wpm for 150 wpm speech, and there were no console errors.
- `cargo build` (Linux): no warnings. **The Windows and macOS capture code could not be compiled in this session** (no Windows/macOS target available). The Windows code has been compiled and run since; see the Windows results above.

## Results from the first build session

- Unit tests: **53 passed** (+1 real-plan test passed when `CUE_SAMPLE_PDF` was set).
- Voice following, end-to-end in Chromium under the production CSP with the network blocked: synthetic speech of the Opening (76 words) and Part 1 (146 spoken words, with ▸ cues) of a real demo plan was followed to the end of each section; the Next button glowed; the section never changed by itself. See [VOICE.md](VOICE.md) for what this did not cover.
- Rust tests: passed. `cargo build` on Linux: no warnings.
- End-to-end on the real Tauri app (Linux, WebKitGTK, Xvfb): **17/17 passed**. This includes a check that an edit is saved to the section being edited and no other. That check caught and led to the fix of a bug where a notification appearing or disappearing reloaded the editor and jumped back to the first section.
- Pause/resume in Chromium with a fake microphone: auto-scroll moved while speech played and stopped about a second after it ended. It held still while the pointer was over the text. Ctrl + Alt + P paused and resumed both auto-scroll and voice following.
- UI flow in Chromium with **every non-local network request blocked**: import, edit, preview, teleprompter (all modes, reference, display panel, compact) and **OCR of a scanned PDF**. No external requests were attempted and there were no console errors.

## Real demonstration plan (demo-plan.pdf)

Imported into **8 run-through sections**: Opening, Parts 1–6 (Part 6 marked optional) and Closing. Planned times were taken from the headings. There are **6 reference sections**: Overview, At a glance, If something goes wrong, Cheat sheet, Tough questions, Checklist. All Do / You should see / Say / How it works tables were converted row by row, including cells that wrap across several lines.

## Checks to do by hand

These need a real Windows 10 or 11 PC, and some need a meeting app or a second device. The results above say which have been done, in full or in part:

| Area | How to test |
|---|---|
| Windows build and per-user install without admin | Option A or B in BUILD_AND_INSTALL.md |
| **Teams screen-sharing privacy** | Procedure in SCREEN_SHARING.md (whole screen and single window) |
| Capture-exclusion badge shows "Protected" | Start the teleprompter. The badge is in the header |
| Always-on-top over Teams, browser and full-screen apps | Open the teleprompter, click into Teams and the browser |
| Transparency, rounded window, dragging, resize grip, lock | Use the header and corner grip, and the lock button |
| Multiple monitors and different scaling (e.g. 100% + 150%) | Move the window to the second screen, close it, reopen it. It should return there. Unplug the monitor and reopen. It should come back on screen |
| Global hotkeys while Teams has focus | Ctrl+Alt+PgDn / PgUp / H with Teams focused |
| Quick answers and the keyboard | With Teams or Notepad in front and a script with a Reference section open, press Ctrl+Alt+Q and type: the words appear in the search box. Press Enter, then type again: the words go to the first app. Repeat with Esc, and by closing the teleprompter while the search is open |
| Hotkey conflicts with company tools | A warning appears in the teleprompter's Display panel if a hotkey is taken |
| Real Word documents | Import a `.docx` downloaded from Google Docs, and one saved by Word, through the app window. Compare the sections, lists and tables with the original |
| Real PowerPoint presentations | Import a `.pptx` with speaker notes, downloaded from Google Slides or saved by PowerPoint, through the app window. Compare it slide by slide |
| Large PDF doesn't freeze the teleprompter | Open Meeting Mode, then import a large PDF (100 MB or more) in the main window. While it is being saved, press the panic hotkey (Ctrl+Alt+H): the teleprompter hides at once |
| Settings from both windows are kept | With the teleprompter open, move it and change the theme in the main window at the same moment. Restart Undercue: both changes are still there |
| Damaged settings file | Close Undercue, replace `prefs.json` in the data folder with a few random characters, then start it: a message says the last good copy was put back, and `prefs.damaged.json` holds the damaged file |
| Damaged script | Open a script, change it and go back to the library. Close Undercue, replace `demo.json` in that script's folder with a few random characters, then start it: the script is still in the library, a message says the last good copy was put back, and `demo.damaged.json` holds the damaged file |
| Only one copy runs | Start Undercue, minimise it, start it again: the first window comes back to the front and only one `undercue.exe` remains |
| Tray icon fallback | Open Meeting Mode with Teams in front. From the Undercue tray icon, choose **Hide or show the teleprompter** twice, turn click-through on with Ctrl+Alt+T and off with **Turn off click-through**, then **Quit Undercue**: each works, and the icon disappears on Quit |
| Clean uninstall | Settings → Apps → Undercue → Uninstall, then check `%LOCALAPPDATA%` |
| AI assistant with a real model | Install Ollama, `ollama pull phi4-mini`, run `npm run eval:ai`, then try ✦ on your demo plan |
| Offline operation | Turn off Wi-Fi, import a PDF and present |
| Voice following with your real microphone and voice | Rehearse a full run with Teams open on the same microphone. Check the Windows microphone permission and how accurately it follows you |
