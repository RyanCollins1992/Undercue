# Undercue: plan for the next stage

This plan covers four things: what was found on a real Windows 11 PC, a code review against the docs, technical research, and product research. It ends with prioritised work broken into small, testable stages. Stages 1 to 10 are done; some have a **Result** note. The findings in section 1 describe the code as it was before Stage 1. Each remaining stage needs your approval before it starts.

Effort scale: **S** = up to half a day, **M** = 1–3 days, **L** = more than 3 days.

### Decisions since this plan was written

- **Home and licence.** The project is public at github.com/RyanCollins1992/Undercue under the MIT licence, free to use. (Q1 resolved.)
- **Name.** The app was renamed **Undercue** (Stage 1b). The "▸ Cue" action-cue feature keeps its name.
- **Audience.** Undercue is a teleprompter for everyday life: talks, video calls, podcasts, toasts, lessons, recordings and software demos. Docs and examples should not assume a software demo.
- **Sample names.** Work-specific product names in tests and docs are replaced with neutral, made-up ones (branch `chore/neutral-sample-names`).
- **Signing (Q2).** Stay free: apply to the SignPath Foundation open-source programme for signed GitHub-built releases, and consider the Microsoft Store later.
- **Speech-model pin (Q11).** The SHA-256 `30f26242…` matches the file published on two independent mirrors (same size, 41,205,931 bytes), so it is committed as the pin in Stage 1.

---

## 1. Summary of findings

### 1.1 Step 1: the state of the build on this Windows PC

Machine: Windows 11 Pro 26H2 (build 26300), Node 24.16.0, npm 11.13.0, WebView2 runtime 159.0.4402.55. Rust stable (cargo 1.100.1, MSVC host) and the Visual Studio Build Tools 2026 C++ workload were installed for this check. The build ran on a copy of the project at `C:\dev\cue-build`, outside OneDrive and the Obsidian vault.

| Command | Result | Notes |
|---|---|---|
| `npm ci` | **Pass** | 119 packages. `npm audit` reports 2 moderate findings, both the old `uuid` that `vosk-browser` depends on (GHSA-w5hq-g745-h8pq). This is already documented in SECURITY.md. There is also an npm deprecation warning for `uuid@9`. |
| `npm test` | **Pass** | 71 passed, 1 skipped (the real-plan test, which needs `CUE_SAMPLE_PDF`). This matches TESTING.md. |
| `cargo test --locked` (src-tauri) | **Pass** | 2 passed (loopback-only AI endpoint; demo ids can't escape the data folder). **The Windows-only code in `capture.rs` and `safety.rs` compiled for the first time, with no errors and no warnings.** |
| `npx tauri build --debug --no-bundle` | **Pass** | Produced `src-tauri\target\debug\cue.exe` (64.5 MB). The Vite build took 351 ms. The speech model was downloaded and repacked using Windows' own `C:\WINDOWS\system32\tar.exe`. |

Nothing failed. There were no Windows-only compile errors.

Extra checks (beyond what was asked):

- **Smoke launch.** `cue.exe` started and showed its main window ("Cue"). It ran for 10 seconds, then was stopped. While idle, neither `cue.exe` nor its WebView2 child processes held any TCP connection. The import, prompter and voice paths were not exercised. The data folder the run created (`%LOCALAPPDATA%\com.cue.teleprompter`, holding only an empty `demos` folder and the WebView2 cache) was deleted afterwards.
- **Display-affinity probe.** On this PC, a plain WinForms window and a layered one both accepted `SetWindowDisplayAffinity(WDA_EXCLUDEFROMCAPTURE)`, and `GetWindowDisplayAffinity` read back `0x11` without error. Microsoft's page says the read-back "succeeds only when the window is layered", but on this build it worked on a non-layered window too. Undercue's own window (transparent, WebView2) still has to be checked in the real app.
- **Speech-model pin.** `scripts/vosk-model.sha256` was not in the project, so the first build recorded the hash of whatever it downloaded: `30f26242c4eb449f948e42cb302dd7a686cb29a3423a8367f99ff41780942498`. This is trust on first use. It has since been checked against two independent mirrors and is committed as the pin in Stage 1.
- **Not run:** the WebDriver end-to-end tests (`tests/e2e`). They are written for Linux (WebKitGTK and `tauri-driver`). On Windows they need `msedgedriver` matching WebView2 159 (Stage 10). No release build or installer was produced.

Toolchain notes: the docs say Node 22 LTS and VS Build Tools 2022. Node 24 and Build Tools 2026 work.

### 1.2 Step 2: code review against the docs

Severity: **High** = could fail a live presentation or break a stated promise. **Medium** = a real bug with a workaround, or a docs claim that isn't true. **Low** = tidy-up.

| # | Severity | Finding | Where |
|---|---|---|---|
| R1 | High | **The window may take focus from Teams when shown.** The prompter is created with `focus: true`, and panic "show" calls `WebviewWindow::show()`. Whether this activates the window on Windows isn't documented. If it does, the next keys go to Undercue, not Teams. **Space** is mapped to Undercue's pause, so a presenter who holds Space to unmute in Teams would toggle Undercue instead. Verify first (checklist #28). | `src/lib/prompterWindow.ts:35`, `src-tauri/src/safety.rs` (`visibility`) |
| R2 | High | **No single-instance guard.** A second copy can't register the safety hotkeys, so its panic key fails. Worse, both copies read and write the same `prefs.json` and `demos\`, so edits can be lost. RESEARCH.md recommends the plugin but it was never added. | `src-tauri/src/lib.rs` |
| R3 | Medium | **Sync storage commands run on the main thread.** Tauri's docs say commands without `async` "are executed on the main thread". `read_source_pdf`/`save_source_pdf` (up to 200 MB), `list_demos` and `copy_source_pdf` block the event loop. While one runs, both windows freeze and the panic hotkey (also dispatched on the main thread) waits. | `src-tauri/src/storage.rs` |
| R4 | Medium | **Preference writes can overwrite each other between windows.** `updatePrefs` queues read-modify-write in a JavaScript promise chain, but each window has its own chain. The main window (`App.tsx`, `Settings.tsx`) and the prompter (session every 300 ms, window rectangle 450 ms after a move) can interleave: both load, both save, one change is lost. The comment in `prefs.ts` says this can't happen. | `src/lib/prefs.ts` |
| R5 | Medium | **Custom commands aren't limited per window.** `build.rs` is plain `tauri_build::build()` with no app manifest, so every window can call every Rust command (for example, the prompter could call `delete_demo` or `ai_chat`). SECURITY.md says "Tauri grants each window only the permissions listed in `src-tauri/capabilities/`". That's true for core and plugin permissions, not for Undercue's own commands. Both windows load only Undercue's bundled code, so this is defence in depth, but the doc overstates it. | `src-tauri/build.rs`, `docs/SECURITY.md` |
| R6 | Medium | **Build script skips the model hash check in two cases.** When `CUE_VOSK_MODEL_FILE` is set, the hash isn't compared with the pin at all. When `public/vendor/vosk/model.tar.gz` already exists, it's bundled without any check. BUILD_AND_INSTALL.md says the model "is checked against `scripts/vosk-model.sha256`". | `scripts/copy-assets.mjs:52,65` |
| R7 | Medium | **Voice following can silently drop out of a build.** If the download or repack fails, the build still succeeds without voice. The repack calls `tar` from PATH. In Git Bash that resolves to GNU tar, which can't read zip files and treats `C:\…` as a remote host. A Windows build started from Git Bash would quietly ship without voice. The CI workflow can't tell either. | `scripts/copy-assets.mjs:76,93` |
| R8 | Medium | **Transparent window plus click-through toggling.** Tauri issue #15947 (open) reports transparent always-on-top windows on Windows 10 sporadically rendering black after `set_ignore_cursor_events` toggles. That's the click-through feature. Issue #16341 (open) reports long-lived transparent windows on Windows 11 going black after display changes. Neither is a Undercue bug, but both affect Meeting Mode. Test (#29, #20). | `src/lib/prompterWindow.ts:30` |
| R9 | Medium | **Mixed-DPI placement.** `applyRect` and `placeForMeeting` set size before position. Moving to a monitor with a different scale then triggers `WM_DPICHANGED`, and the window can arrive the wrong size. Setting position first, then size, avoids this. (Tao #1297, fixed, was about logical positions. Undercue already uses physical ones.) | `src/prompter/win.ts:46,73` |
| R10 | Low | **"Masked" shows a "could not be restored" notice every 4 seconds.** `reassert` treats only `excluded`, `limited` and `unsupported` as settled. On Windows before 2004, `masked` is re-applied on every tick with `reapplied: true`, so the notice repeats. Such builds are rare now (all are out of support). | `src-tauri/src/capture.rs:76` |
| R11 | Low | **Nothing happens on sleep, wake or display change, except the 4-second capture check.** Always-on-top isn't re-asserted (tao #1234, open, says runtime topmost changes are occasionally lost). Hotkeys aren't re-registered after resume. The RegisterHotKey docs say nothing about sleep, so this is unverified. | `src-tauri/src/lib.rs` |
| R12 | Low | **Deprecated audio API.** Voice uses `ScriptProcessorNode`, which processes audio on the prompter page's main thread, so a busy page can drop audio. `AudioWorklet` is the replacement. | `src/lib/voice/engine.ts:81` |
| R13 | Low | **The model check uses an HTTP `HEAD` request.** `fetch(MODEL_URL, { method: 'HEAD' })` hasn't been tested against Tauri's asset protocol on Windows. If it's refused, voice reports "model not included" even when it is. | `src/lib/voice/engine.ts:60` |
| R14 | Low | **A damaged `prefs.json` is silently replaced with defaults** on the next save. Nothing tells the user, and no backup is kept. | `src-tauri/src/storage.rs:163` |
| R15 | Low | **Unmaintained dependency.** `vosk-browser` has no GitHub releases, 25 open issues, and its last npm release was 0.0.8 (2022). Its worker uses `new Function`. Undercue loads it as a separate same-origin worker file, which keeps `unsafe-eval` out of the windows' CSP. | `package.json` |

**Docs that don't match the code**

| Doc | Claim | Reality |
|---|---|---|
| SCREEN_SHARING.md step 2; TESTING.md table | Badge says **"Private"** | The badge says **"Protected"** (`Prompter.tsx:784`) |
| BUILD_AND_INSTALL.md "Source review" | "about 300 lines of Rust" | 889 lines across 6 files |
| BUILD_AND_INSTALL.md, VOICE.md | Model checked against the pin | Not checked when `CUE_VOSK_MODEL_FILE` is set or the model already exists (R6). The pin file isn't in the project. |
| SECURITY.md "Permissions" | Each window gets only its listed permissions | True for core and plugin permissions, not for app commands (R5) |
| SECURITY.md, USER_GUIDE.md | Safety hotkeys "registered from Undercue's native code whenever Undercue is running" | Registered natively, but the request comes from the main window's page after it loads (`App.tsx:77`). If that page fails to load, they're never registered. |
| `src/lib/prefs.ts` comment | "the main window and the teleprompter never overwrite each other's preference changes" | Not true across windows (R4) |
| BUILD_AND_INSTALL.md prerequisites | Node 22, VS Build Tools 2022 | Node 24 and Build Tools 2026 also work. List as minimums. |

What checked out: the capture code does what the docs say (handle checks, read-back, masking fallback, re-apply before show). The loopback-only AI gateway is enforced and tested. The storage id check holds. The sanitiser is a strict allow-list. Click-through can't be enabled without its hotkey. Settings refuses duplicate shortcuts, so the prompter's `unregister` can't release the panic key. (Later found wrong: an edited settings file could still do it. Since fixed in `safety.rs`.) The CSP has no `unsafe-eval`. Closing the main window exits the app.

### 1.3 Step 3: technical research

#### a. Capture protection

What the OS promises (Microsoft):
- `WDA_EXCLUDEFROMCAPTURE` (0x11): "The window is displayed only on a monitor. Everywhere else, the window does not appear at all." It was introduced in Windows 10 2004. Earlier versions behave as `WDA_MONITOR` (blank box).
- It works only when DWM is composing. Microsoft says it is **not** a security feature or DRM: "there is no guarantee … for example where someone takes a photograph of the screen."
- The window must be top-level and belong to the calling process. Undercue checks both.
- Microsoft's Recall guidance uses the same API (with `WDA_MONITOR`) to keep windows out of Recall.

How meeting apps capture the screen (what could be confirmed):
- **Chrome and Edge (Google Meet, Teams on the web):** Chromium uses Windows.Graphics.Capture (WGC) for screen capture only on **Windows 11 24H2 and later** (`IsWgcEnabledForScreenCapture()` in `desktop_capture_device.cc`). Older builds use another capturer, probably DXGI Desktop Duplication, but that wasn't confirmed in source. So results can differ between Windows 10, Windows 11 23H2 and 24H2+. This PC (26H2) is on the WGC path.
- **Zoom (Windows), Settings → Share Screen → Advanced → Screen capture mode:** Auto; Capture with window filtering; Advanced capture with window filtering; Advanced capture without window filtering; Legacy operating systems; Secure share with window filtering. In Zoom's wording, "window filtering" hides **Zoom's own windows** only. It isn't about other apps' affinity settings. Each mode needs testing.
- **New Teams and Webex:** no Microsoft or Cisco page describes their capture method or how they treat excluded windows. Unknown. Test only.
- **IOActive research (Aug–Sep 2026):** in normal use, the flag keeps windows out of Print Screen, Snipping Tool and Zoom/Teams/Meet sharing. It "fails open" in Remote Desktop sessions (DWM is off) and in VMs without GPU acceleration. Code injected into the owning process can clear it. "Certain DXGI / direct-GPU capture paths can, on some GPU and driver combinations, still capture" the window. Kernel-level tools bypass it. Another process calling `SetWindowDisplayAffinity` on Undercue's window gets `ERROR_ACCESS_DENIED`.

Known failure cases to tell presenters about: Remote Desktop into the presenting PC; VMs; some GPU/driver capture paths; capture cards and cameras; endpoint, DLP or proctoring tools; Windows before 2004 (masked only).

**macOS 15+.** Apple's pages couldn't be fetched this session (the forum search returned HTTP 429, and the docs render with JavaScript). Secondary sources agree that `NSWindow.sharingType = .none` is ignored by ScreenCaptureKit from macOS 15, with some reporting 15.4. They cite an Apple Developer Forums thread (792152) and an Apple DTS answer that there is no public API to prevent capture. Tauri issue #14200 tracks the same problem. Undercue's "Limited" status and its use of no private APIs are the right response. The Apple wording should be re-checked before any macOS release.

Responsible use: Undercue's purpose is the presenter's own speaker notes, the same as PowerPoint's presenter view. Many "invisible" overlay apps are marketed for hiding assistance in job interviews or exams. Undercue should not market or build features to evade proctoring, interview rules or IT controls. It should keep the honest "the OS accepted it" versus "verified in a real share" language. See open question Q10.

#### b. Extra import formats

| Format | Option | Licence | Notes |
|---|---|---|---|
| .txt, .md | **Undercue's own small parser, no dependency** | n/a | Undercue only needs headings → sections, paragraphs, lists, bold/italic. Output goes through `sanitize.ts`. If full Markdown is wanted: `markdown-it` 15.1.0 (MIT, "safe by default"; confirm `html: false`), or `marked` 18.4.2 (MIT, does **not** sanitise). |
| .docx | **A:** `fflate` 0.8.4 (MIT, no dependencies, ~8 kB) plus Undercue's own reader for `word/document.xml` (paragraph styles → headings, lists, bold/italic) | MIT | One tiny dependency and a small attack surface. Handles the common cases but not every Word edge case. |
| | **B:** `mammoth` 1.13.1 | BSD-2-Clause (MIT-compatible; keep its notice) | Mature, style maps, browser build. Brings 8 dependencies (including `jszip`, which is MIT-or-GPL: choose MIT; `@xmldom/xmldom`; `underscore`). Past advisories: CVE-2025-11849 (external image path traversal, fixed in 1.11.0); prototype pollution and ReDoS (GHSA-89qm-22qm-xf5h, GHSA-fp33-4hh4-xjj5), both fixed by 1.12.3. 1.13.1 is past all of them. Its output is **not** sanitised. |
| .pptx (with speaker notes) | **`fflate` plus Undercue's own reader:** `ppt/presentation.xml` → slide order; `ppt/slides/slideN.xml` → text; each slide's `_rels` → `notesSlide` relationship → `ppt/notesSlides/notesSlideN.xml` → notes | MIT | Same dependency as docx option A. `pptxtojson` 3.0.3 (MIT) exists but pulls in jszip, tinycolor2 and txml, and its notes output wasn't verified. `officeParser` depends on tesseract.js and pdfjs and wants Node ≥ 22. Not recommended. |

Safety for all zip formats: cap the uncompressed size and file count (fflate's changelog warns of up to 1032× expansion), never follow external relationships (`TargetMode="External"`), ignore images and embedded objects, and HTML-escape all text before `sanitize.ts`.

**Recommendation:** add `fflate` only, write small Undercue readers for docx and pptx, and no Markdown dependency. That's one new dependency (MIT, no transitive dependencies). The mammoth alternative is open question Q4.

#### c. Speech recognition: sherpa-onnx vs Vosk

| | Vosk (current, via vosk-browser) | sherpa-onnx streaming Zipformer |
|---|---|---|
| Code licence | Apache-2.0 | Apache-2.0 (v2.0.4, released 2026-12-09) |
| Model licence | `vosk-model-small-en-us-0.15`: Apache-2.0 | **Not stated** on sherpa's English streaming model pages. The models are LibriSpeech-trained icefall checkpoints. Needs checking per model before bundling (Q5). |
| English model | 40 MB; stated WER 9.85 (LibriSpeech test-clean), 10.38 (TED-LIUM) | `streaming-zipformer-en-20M`: encoder 41 MB int8 (+ ~0.8 MB decoder/joiner). No published WER found. |
| Restrict to script words | **Yes** (grammar). Undercue uses this. | **No.** Hotwords only *boost* phrases (Aho-Corasick), need `modified_beam_search`, and transducer models only. |
| Browser/WASM | Works today (same-origin worker) | Official `wasm/asr` build via emsdk 4.0.23. The example .wasm is 10 MB plus model preloaded into a .data file. COOP/COEP and threads requirements are not documented and must be tested in WebView2. |
| Native | — | Official Rust crate `sherpa-onnx = "2.0.4"`. Its build script **downloads native libraries at build time** (a supply-chain point). Tauri examples exist. |
| Maintenance | vosk-browser has no releases; 25 open issues | Very active |

Note the trade-off. Undercue's following works well partly *because* Vosk's grammar restricts recognition to the section's words. A free-vocabulary engine with hotword boosting will hear off-script speech as real words, which could produce more false forward matches. The benchmark must test asides and interruptions with real audio, not just accuracy.

**Benchmark design** (extends `tests/voice-bench.test.ts`; nothing is recorded by default):

1. **Corpus (opt-in, local, outside the repo).** 10–15 minutes of rehearsals: 3+ speakers and accents, laptop mic and headset, quiet and noisy (fan, café), and the scenarios from the existing benchmark (clean read, skipped sentence, aside, interruption containing script words, re-reading). Keep each WAV with its script and a hand-corrected transcript with word timings. Store under a user-chosen folder via `CUE_VOICE_CORPUS=…`. Never commit audio. Record only with each speaker's written consent and delete when finished.
2. **Runner.** For each engine, play the WAV into headless Chromium through `--use-fake-device-for-media-stream --use-file-for-fake-audio-capture=<wav>`, the same approach as the earlier Chromium tests. Load the engine's WASM under Undercue's CSP with the network blocked. Log every partial and final result with a timestamp to JSON.
3. **Scoring (vitest, offline).** Feed each log through `Follower`, replaying timestamps, and compare with the ground-truth timings. Metrics: **max words ahead of the speaker** (must be ≤ 2), end-of-section lag, time to first match, backward jumps, "Off script" correctness during asides, WER against the transcript, engine load time, CPU (`performance.now()` per chunk) and memory.
4. **Decision rule (from RESEARCH.md).** Switch only if sherpa-onnx is clearly better on accented or noisy audio, with no regression in "never ahead". Also require a confirmed model licence and a WASM build that runs under the current CSP without new permissions.

#### d. Robustness

- **Single instance:** `tauri-plugin-single-instance` (MIT/Apache-2.0, part of plugins-workspace). It has no JavaScript API and needs no capability. It must be registered **first**. Its callback gets `(app, args, cwd)`; use it to show and focus the existing main window. Its docs list Rust 1.94+ (Cargo.toml says `rust-version = "1.80"`; raise it).
- **Tray icon:** enable Tauri's `tray-icon` feature (no new crate). Build with `TrayIconBuilder` and a menu (Hide/Show prompter, Turn off click-through, Quit) that calls the same functions as `safety.rs`. The tray is visible to the user and goes away when Undercue quits, so it doesn't break the "no background processes" promise.
- **Sleep/wake:** `WM_POWERBROADCAST` / `PBT_APMRESUMEAUTOMATIC` is always sent on resume. Tauri has no documented Windows resume event. `RunEvent::Resumed` is described generically and its issues are mobile. Tao has a global `with_msg_hook`, but Tauri doesn't expose it. Cheapest robust approach: extend the existing 4-second visible-window check to also re-assert always-on-top and check hotkey registration. Add a native subclass (`SetWindowSubclass` on the prompter HWND for `WM_POWERBROADCAST`/`WM_DISPLAYCHANGE`) only if manual test #20 fails.
- **DPI:** Microsoft lists "not using the suggested rectangle in `WM_DPICHANGED`" as a common pitfall. Tao handles `WM_DPICHANGED` itself. Undercue should set position before size (R9) and test 100%/150% (#16).
- **Monitor changes:** no Tauri event exists. Undercue already re-checks on-screen placement when opening. Add the same check to the periodic tick.

#### e. Packaging

- **Signing options:**
  - **Azure Artifact Signing** (formerly Trusted Signing) starts at $9.99/month on a paid Azure subscription. **Public-trust certificates for individual developers are only for the US and Canada.** Organisations in the EU (Ireland included) are eligible, with 1–30 business days for validation. So, as an individual in Ireland: register a business, or buy an OV certificate from a CA (yearly cost, hardware token or cloud key).
  - Unsigned: Windows shows "Windows protected your PC". **Windows 11 Smart App Control blocks unsigned files** unless they have reputation.
- **SmartScreen:** Microsoft: "EV certificates no longer bypass SmartScreen". Reputation builds per certificate over "several weeks and hundreds of clean installs". Signing every release with the same certificate carries reputation forward. Microsoft's App Control guidance says to sign **every** executable an installer drops, not just the installer.
- **Per-user install:** NSIS `currentUser` installs to `%LOCALAPPDATA%` without admin (current config). Corporate AppLocker default rules usually allow only Program Files and Windows for standard users. That comes from general knowledge of the default rule set, not re-checked this session. A per-user install may then be blocked, which is why the per-machine MSI exists for IT.
- **WebView2:** the current `skip` mode needs no network and adds no size. Tauri calls it "not recommended" because the app won't start without the runtime. The runtime ships with Windows 10 (April 2018+) and 11. `offlineInstaller` adds about 127 MB and needs no network. The bootstrapper modes need the internet, which conflicts with Undercue's offline promise. Keep `skip` and document it, or offer an IT build with `offlineInstaller` (Q7).
- **Things endpoint protection may flag:** an unsigned exe in `%LOCALAPPDATA%`; global hotkey registration (looks like a keylogger to some heuristics, though `RegisterHotKey` sees only its own combinations); display affinity (used by some malware to hide windows); microphone use; a WASM speech engine using `new Function`. Help IT by signing, keeping SECURITY.md accurate, publishing SHA-256 sums, and using no network.

---

## 2. Prioritised work, as small testable stages

Order: cheap and safety-critical first. Each stage gets its own branch, created from `master`, and one commit or patch for review. You approve each commit or push. After each stage I'll list every file changed and what changed in it.

> **Before Stage 1 (done):** the repository is github.com/RyanCollins1992/Undercue, with `master` holding the code exactly as received.

### Stage 1 — Build and docs hygiene (S) · `chore/build-and-docs-hygiene`
- **Goal:** builds are verified and reproducible, and the docs match the code.
- **Files:**
  - `scripts/copy-assets.mjs`: always compare with the pin, including for a local file or an existing model; on Windows use `%SystemRoot%\System32\tar.exe` explicitly; add `CUE_REQUIRE_VOICE=1` to fail the build if the model is missing.
  - `scripts/vosk-model.sha256`: new, after checking the hash independently.
  - `.github/workflows/build-windows.yml`: set `CUE_REQUIRE_VOICE=1`.
  - `docs/SCREEN_SHARING.md`, `docs/TESTING.md`: "Private" → "Protected".
  - `docs/BUILD_AND_INSTALL.md`: Rust line count, toolchain minimums, the pin.
  - `docs/SECURITY.md`: command scoping wording, how hotkeys are registered.
  - `src/lib/prefs.ts`: fix the comment.
- **Tests:** move the hash and pin logic into a small exported module (`scripts/model-pin.mjs`). Add `tests/model-pin.test.ts` covering: pin match, pin mismatch fails, local file checked, existing model re-checked, missing model fails with `CUE_REQUIRE_VOICE`.
- **Manual check:** delete `public/vendor/vosk`, run `npm run build` from Git Bash and from PowerShell; both bundle the model. Corrupt the pin; the build refuses.

### Stage 1b — Rename to Undercue (S) · `feat/rename-to-undercue`
- **Goal:** the app, installer, window titles and docs say Undercue; the README speaks to everyday presenters.
- **Files:** `src-tauri/tauri.conf.json` (product name, identifier `io.github.ryancollins1992.undercue`, publisher), `src-tauri/Cargo.toml`, `package.json`, window titles, user-visible "Cue" text, all docs. Build and test variables keep their `CUE_` prefix (`CUE_REQUIRE_VOICE`, `CUE_VOSK_MODEL_FILE`, `CUE_APP`, `CUE_SAMPLE_PDF`) so existing scripts and CI keep working.
- **Not renamed:** the "▸ Cue" action-cue feature.
- **Note:** a new identifier means a new data folder. Nobody has real data in the old one yet, so no migration is needed.
- **Tests:** `npm test`, `cargo test`, a debug build, and a search for any leftover user-visible "Cue" app name.

### Stage 1c — Everyday wording in the app (S) · `feat/everyday-wording`
- **Goal:** the app's own screens speak to any presenter, not only software demos. Today the home screen says "Your demonstrations", "Import a demonstration plan" and "Drop a demo plan".
- **Files:** `src/screens/Home.tsx`, `src/screens/EditorScreen.tsx` (section labels and hints), `docs/USER_GUIDE.md`, and any test that checks those strings.
- **Not changed:** the data format (`demo.json`) and internal names, so existing scripts still load.
- **Tests:** `npm test`; e2e selectors still match; manual look at the home and editor screens.
- **Left for later:** the AI assistant's instructions (`src/lib/ai/prompt.ts`) still describe a "live software demonstration". Changing them changes what the model writes, so it needs its own change with the AI golden tests re-run against a real local model.

### Stage 2 — One copy of Undercue at a time (S) · `fix/single-instance`
- **Goal:** a second launch focuses the existing window and doesn't compete for hotkeys or files.
- **Files:**
  - `src-tauri/Cargo.toml`: add `tauri-plugin-single-instance` (MIT/Apache-2.0); raise `rust-version`.
  - `src-tauri/src/lib.rs`: register the plugin first; the callback shows, unminimises and focuses `main`.
  - `docs/DEPENDENCIES.md`, `docs/SECURITY.md`.
- **Tests:** `cargo test` still passes. Add an e2e check in Stage 10: launch twice, one process remains.
- **Manual check:** start Undercue twice (checklist #26).

### Stage 3 — Keep the main thread free (S) · `fix/async-storage-commands`
- **Goal:** importing or saving a large PDF never freezes the prompter or delays the panic hotkey.
- **Files:** `src-tauri/src/storage.rs`: mark file-heavy commands `#[tauri::command(async)]` (or `async fn` with `spawn_blocking`).
- **Tests:** existing Rust and unit tests. Add a Rust test that `atomic_write` and the readers still work, using a temporary folder.
- **Manual check:** import a 100+ MB PDF while Meeting Mode is open; press Ctrl+Alt+H during the save; the prompter hides at once.

### Stage 4 — Preferences can't overwrite each other (S–M) · `fix/prefs-atomic-update`
- **Goal:** changes from the main window and the prompter never cancel each other out.
- **Files:**
  - `src-tauri/src/storage.rs`: new `update_prefs(patch)` that applies a JSON merge patch under a Rust `Mutex`, then writes atomically.
  - `src/lib/prefs.ts`, `src/lib/store.ts`: send patches, not whole files.
  - Callers in `App.tsx`, `Settings.tsx`, `Prompter.tsx`: unchanged where possible.
  - Also keep `prefs.json.bak` and tell the user when a damaged file is replaced (R14).
- **Tests:** Rust unit test for merge-patch semantics (nested objects, nulls, arrays replaced). Vitest: two interleaved updates both survive (fake store).
- **Manual check:** move the prompter while changing theme in Settings; both are kept after restart.

### Stage 5 — Capture-status correctness (S) · `fix/capture-status-decisions`
- **Goal:** the status chip and notices are always truthful and never noisy.
- **Files:** `src-tauri/src/capture.rs`: pull the "re-apply or not" decision into a pure function used by all platforms; treat `masked` as settled; never report `reapplied` unless the status actually changed.
- **Tests:** Rust unit tests for the decision table (every status × wanted/not wanted), runnable on any OS.
- **Manual check:** Settings shows "Protected" with no error code (#10); no repeated notice.

### Stage 6 — Don't take focus from the meeting app (S–M, verify first) · `fix/show-without-focus`
- **Goal:** showing the prompter (open, panic show, tray show) leaves Teams or Zoom focused.
- **Files:**
  - `src/lib/prompterWindow.ts`: `focus: false`.
  - `src-tauri/src/safety.rs`: on Windows, show with `ShowWindow(hwnd, SW_SHOWNOACTIVATE)` through `windows-sys` (already a dependency), or Tauri's `focusable` option if it behaves the same.
  - The Space shortcut only applies while the prompter has focus. Keep it, but make sure the window isn't focused by accident.
- **Tests:** an e2e check that `document.hasFocus()` is false in the prompter after a native show.
- **Manual check:** checklist #28. With Teams focused, Ctrl+Alt+H twice; then hold Space to unmute; Teams unmutes and Undercue doesn't pause.
- **Result of verifying first:** on this PC, panic show did not take the focus from another program (Windows' focus-theft protection blocked it). The window library (tao 0.38) re-shows the window with `SW_SHOW` after any style change, which activates it whenever Windows allows, so the risk is real on other set-ups. Showing the window directly with `SW_SHOWNOACTIVATE` would desynchronise the library's visibility state and could make panic hide fail, so instead `safety.rs` hands the focus back to the other program's window if the teleprompter took it. `focus: true` was kept: it only affects window creation, and turning it off would stop Space and the arrow keys working right after opening the teleprompter from the main window.

### Stage 7 — Tray icon as a safety fallback (S–M) · `feat/tray-fallback`
- **Goal:** if a hotkey is taken and the main window is hidden behind the meeting, the presenter can still hide the script or get the mouse back.
- **Files:**
  - `src-tauri/Cargo.toml`: `tauri` features `["tray-icon"]`.
  - `src-tauri/src/lib.rs`: tray with Hide/Show prompter, Turn off click-through, Quit. All call the existing `safety.rs` functions.
  - `docs/MEETING_MODE.md`, `docs/USER_GUIDE.md`, `docs/SECURITY.md` (the tray is visible and goes away on Quit).
- **Tests:** Rust unit test that the menu ids map to the right actions.
- **Manual check:** checklist #27.
- **Result:** the tray lives in a new `src-tauri/src/tray.rs`, with an extra **Open Undercue** item. `tray-icon` was already in the lock file, so no new crates. On this PC Windows registered the icon (tooltip "Undercue") but put it in the hidden icons, so the docs say how to pin it and how to reach it with Win + B. In the test session every menu item worked with the mouse and from the keyboard (see TESTING.md); Teams full-screen is still to be checked.

### Stage 8 — Sleep, wake and display changes (S, then M only if needed) · `fix/resume-and-display-changes`
- **Goal:** after sleep, monitor unplug or a scale change, the prompter is still on top, protected, reachable and on screen.
- **Files:**
  - `src/prompter/Prompter.tsx`: the periodic tick also re-asserts always-on-top and checks the window is on a connected monitor.
  - `src-tauri/src/safety.rs`: `safety_state` reports whether hotkeys are still registered; re-register if not.
  - `src/prompter/win.ts`: position before size (R9).
  - Only if #20 fails: a small `WM_POWERBROADCAST`/`WM_DISPLAYCHANGE` subclass in a new `src-tauri/src/winmsg.rs`.
- **Tests:** unit tests for `onScreen` and `placeRect` with mixed-scale monitors and a removed monitor. Rust test for hotkey re-registration state.
- **Manual check:** checklist #16, #17, #20.
- **Result:** two findings changed the design. The window library ignores a repeated always-on-top request, so `safety.rs` asks Windows directly (`SetWindowPos`). The hotkey plugin only knows its own list, so a missing hotkey is retried and both are registered afresh after waking. These checks run natively every 4 seconds, because the teleprompter page pauses while hidden. The page checks only that the window is on a connected monitor. No `winmsg.rs` was needed so far; real sleep (#20), a real unplug (#17) and two monitors at different scales (#16) still have to be tried.

### Stage 9 — Limit Rust commands per window (S–M) · `fix/command-scoping`
- **Goal:** each window can call only the commands it needs, as SECURITY.md describes.
- **Files:**
  - `src-tauri/build.rs`: `tauri_build::try_build(Attributes::new().app_manifest(AppManifest::new().commands(&[…])))`.
  - `src-tauri/capabilities/main.json`, `prompter.json`: list allowed commands. The prompter gets no storage writes except prefs, no delete, and no AI.
  - `docs/SECURITY.md`.
- **Tests:** e2e check that calling `delete_demo` from the prompter is refused.
- **Manual check:** full app run-through: import, edit, present, Meeting Mode, AI check (Ollama off).
- **Result:** done as planned, except that a Rust test tries every command from each window with the app's real permissions, instead of one e2e check. The teleprompter's unused built-in permissions were then removed on `fix/trim-teleprompter-permissions`.

### Stage 10 — End-to-end tests on Windows (M) · `test/e2e-windows`
- **Goal:** the existing 30 WebDriver checks run on Windows too.
- **Files:**
  - `tests/e2e/e2e.py`: driver selection by OS (msedgedriver matching WebView2 159 plus `tauri-driver`).
  - New checks: single instance, focus after show, command scoping.
  - `docs/TESTING.md`.
  - Optional: a manual-trigger CI job on `windows-latest`.
- **Tests:** this stage *is* tests.
- **Manual check:** run `python tests/e2e/e2e.py` on this PC and get all pass.
- **Result:** Windows got its own tests in `tests/e2e/windows` instead (`npm run e2e:build`, `npm run e2e`), and the Python ones stay for Linux. The planned route needed `tauri-driver` and an `msedgedriver` that matches each WebView2 update. The new tests talk to WebView2's debugging port from Node, so there is no new dependency. They run on every pull request. Focus after showing is still covered only by Rust tests and the manual checklist, because an end-to-end version depended on what else was happening on the PC. The AI assistant is not covered on Windows yet.

### Stage 11 — Text and Markdown import (S) · `feat/import-text-markdown`
- **Goal:** import `.txt` and `.md` scripts. `#`/`##` headings (or blank-line blocks) become sections, and the same review flags apply.
- **Files:**
  - New `src/lib/text/markdown.ts`: a small parser producing the existing `structure` input.
  - `src/lib/importer.ts`: dispatch by extension and magic bytes.
  - `src/App.tsx`: accept the new extensions in the picker and drag-drop.
  - `src-tauri/src/storage.rs`: store the source file generically (rename `source.pdf` handling to `source.<ext>`, keeping old demos readable).
  - `docs/USER_GUIDE.md`.
- **Tests:** fixtures `tests/fixtures/*.md|txt`. Headings → sections; "Say:" lines; no HTML passes through; repeat imports are identical.
- **Manual check:** import a Markdown script and present it.
- **Result:** done, with these differences. A plain text file starts a new section at a gap of two or more empty lines, or a divider line, not at every empty line, which would have made each paragraph a section. The prose stays in the speaking script in its own order unless the file has "Say:" lines; the PDF rules would have moved sentences such as "I will never forget…" to the reminders. The Windows end-to-end tests import a Markdown file and present it.

### Stage 12 — Word (.docx) import (M) · `feat/import-docx`
- **Goal:** Word headings become sections; body text, lists and bold carry over; images and links are ignored with a review flag.
- **Files:**
  - `package.json`: `fflate` (MIT).
  - New `src/lib/office/zip.ts` (size and count caps, no external relationships).
  - New `src/lib/office/docx.ts`.
  - `src/lib/importer.ts`.
  - `scripts/make-fixtures.py`: generate .docx with `python-docx` (MIT, dev-only).
  - `docs/DEPENDENCIES.md`.
- **Tests:** heading levels, lists, a zip bomb rejected, an external-relationship image ignored, a non-docx zip rejected, output sanitised.
- **Manual check:** import a real Word demo plan.
- **Result:** built with `fflate` 0.8.4 and Undercue's own reader. Short bold lines also work as headings, because many people don't use Word's heading styles. Tested with documents made by `python-docx` and by hand, and in the real app. The importer was also run on 43 real documents, six of them saved by Word itself, and the only words left out were ones it leaves out on purpose. A file downloaded from Google Docs is still to be checked.

### Stage 13 — PowerPoint (.pptx) import with speaker notes (M) · `feat/import-pptx-notes`
- **Goal:** one section per slide, in slide order. Speaker notes → speaking script. Slide text → key points. Hidden slides flagged.
- **Files:**
  - New `src/lib/office/pptx.ts`.
  - `src/lib/importer.ts`.
  - `scripts/make-fixtures.py` (`python-pptx`, MIT, dev-only).
  - `docs/USER_GUIDE.md`.
- **Tests:** slide order follows `presentation.xml` (not file names); notes found via the slide's relationship; slides without notes flagged; the same caps as docx.
- **Manual check:** import a real deck with notes and compare it slide by slide.
- **Result:** built with the same readers as Word import, and no new dependency in the app. Hidden slides are imported and marked as optional. Tested with a presentation made by `python-pptx`, with ones built by hand, and in the real app. The importer was also run on 84 sample presentations from the Apache POI project, 77 of them saved by PowerPoint, and compared with `python-pptx`: no words were missing in 554 slides. One downloaded from Google Slides is still to be checked.

### Stage 14 — Quick wins from the shortlist (S each, one branch per item)
See section 3. Each item gets its own branch, unit tests for any logic, and one manual check.
- **I1 + I2 result** (`feat/read-time`): built with no new dependency or permission. Reading time shows in the editor. Ahead or behind, and the colour changes, show in Meeting Mode and the expanded teleprompter. Position within a section isn't used. Measuring pace from a real voice is still to be checked by hand.
- **I4 result** (`feat/rolling-backups`): built with no new dependency. Because the editor saves whenever you stop typing for a moment, versions are spaced out in time instead of being the last ten saves. A script whose file and backup are both damaged or missing is now repaired from its latest version.
- **I12 result** (`feat/quick-answers`): built with no new dependency. The hotkey (Ctrl+Alt+Q) borrows the keyboard, and choosing a line or pressing Esc gives it back. Golden rule 3 stays as written: this is the one case, it happens only when the presenter asks for it, and native code refuses it unless one of the teleprompter's hotkeys has just been pressed. Typing in a real meeting app before and after is still to be checked by hand.

### Stage 15 — Rehearsal mode with a private post-run report (L) · `feat/rehearsal-report`
See section 3. No audio is ever stored. The report holds only aligned statistics in memory, and is saved only if the user clicks Save.

### Stage 16 — First-run meeting check (M) · `feat/meeting-check`
See section 3.

### Stage 17 — Speech engine benchmark (M–L) · `test/voice-engine-benchmark`
- **Goal:** a decision on Vosk vs sherpa-onnx based on evidence. This stage doesn't switch engines.
- **Files:**
  - New `tests/voice-audio-bench/` (runner + scorer).
  - `tests/voice-bench.test.ts`: share the scoring code.
  - `docs/RESEARCH.md`: results.
  - A sherpa-onnx WASM build kept **outside** the app bundle until the decision.
- **Tests:** the scorer is unit-tested with synthetic logs (known ahead and lag values).
- **Manual check:** record the corpus with consent; run both engines; review the table.

### Stage 18 — Packaging and signing (S–M, after Q2) · `chore/signing`
- **Goal:** a signed per-user installer and MSI, with SHA-256 sums.
- **Files:**
  - `src-tauri/tauri.conf.json` (`bundle.windows.signCommand`, `digestAlgorithm`, `timestampUrl`).
  - `.github/workflows/build-windows.yml` (secrets).
  - `docs/BUILD_AND_INSTALL.md`.
- **Tests:** CI verifies the signatures with `signtool verify /pa` on the exe and MSI.
- **Manual check:** install on a clean Windows 11 with Smart App Control on (#30).

---

## 3. Improvement ideas

### 3.1 What competitors and built-in tools offer

| Product | Platforms | Features users value | What feels premium | Price / model | Account / cloud |
|---|---|---|---|---|---|
| PromptSmart | iOS, Android, Windows/macOS (Studio) | Voice-tracked scrolling that stops when you pause; semi-transparent window over a meeting; browser/phone remote | Patented voice tracking; on-device recognition | $9.99/mo or $99.99/yr (Starter); $19.99/mo Team | Account needed for Studio, remote and sync |
| Speakflow | Web, Windows, macOS, mobile | Voice "Flow" scrolling; desktop overlay with opacity/always-on-top; phone remote; mirroring; recording | Team collaboration; synced devices | Free (10 min/month voice, no desktop app); $15/mo, $35/mo, $89/mo billed yearly | Account and cloud for all scripts |
| BIGVU | iOS, Android, web | Prompter plus recording; AI script writer; captions; AI eye-contact fix | AI video tools, 4K, dubbing | Free with watermark; $12–49/mo; in-app prices differ from the site | Account; uploads to its cloud |
| Teleprompter.com | iOS, Android, Mac, web | Voice scroll; WPM-based speed; mirroring; remotes (Bluetooth, foot pedal, Apple Watch); import TXT/Word/PDF; dyslexia-friendly fonts | Polished UI; on-device AI rephrasing; gimbal support | Free (watermark); Pro $19.99/mo or $89.99/yr | Account; cloud storage |
| CuePrompter | Browser | Simple scroll, mirror, size and colour | Free, no limits | Free (upsell to Teleprompter.com) | None |
| Mac notch prompters (Notchie, NotchPrompter, Notch, Moody) | macOS (one claims Windows) | Text in the notch right under the camera; hover to pause; voice tracking; phone remote | Eye contact by placement | One-off $4–39; NotchPrompter is open source | Mostly local |
| PowerPoint Presenter View + Speaker Coach | Windows, Mac, web | Notes, next slide, zoom, pen; Speaker Coach rehearsal report (pace, fillers, pitch, reading slides, inclusive language) | Built in; private report | Speaker Coach free in preview | **Speech is sent to Microsoft's cloud** |
| Teams Speaker Coach | Teams (scheduled meetings, PowerPoint Live) | Live private tips; private report after the meeting | Built into the meeting | Licence not confirmed | Microsoft cloud |
| Keynote presenter display | Mac | Notes, timer, next slide, rehearse mode, iPhone/iPad remote (Multipeer over Wi-Fi) | Seamless Apple remote | Free | Local/Apple devices |
| Google Vids | Web | Teleprompter for recording; Slides speaker notes become scene scripts | Built into Workspace | Workspace licence | Google cloud |

Not found: "Teleprompter Premium (Joe Allen)" and "Presentation Prompter" official pages, Zoom presenter-coaching features, and Google Meet speaker coaching. Moody's details come only from competitor comparison pages.

**Where Undercue is different:** offline and private by design, honest about capture protection, with tools for **live delivery** (actions, reminders, reference sections, Meeting Mode) whether the talk is a demo, a lesson, a speech or a video call, and no account or subscription.

### 3.2 What users complain about

From App Store review feeds (BIGVU 50+50, Teleprompter.com 50+50, PromptSmart 33, Notchie 1) and two Hacker News threads. Reddit was not reachable. Tallies count 1–3 star reviews in the most-recent feeds.

| Theme | Approx. count | Typical complaints (paraphrased) |
|---|---|---|
| Reliability (crashes, lost scripts or recordings) | ~28 | An update wiped scripts; constant crashes; scripts lost after a layout change |
| Subscriptions, trials, watermarks | ~20 | Charged after cancelling a trial; paid but treated as free; watermark on "free"; $90–100/yr |
| Voice scroll errors / losing place | ~12 | Stopped recognising the voice; sped up mid-line; stopped mid-recording; unreliable alongside Zoom |
| Support | ~12 | No reply to subscription or freeze reports |
| Text formatting | 4 | Can't change colour; duplicated text on import; punctuation lost on paste |
| Scroll speed | few | Slider too coarse; wants a numeric WPM; speed tied to font size |
| Eye contact / looking like you're reading | few | Viewers notice unless you look at the very top near the lens; AI eye fix is hit or miss |
| Hardware prompter | 1 | Can't flip text vertically for a mirror rig |
| Privacy / cloud | 1–2 | Forced cloud upload before download; forced sign-up |

Note: "being seen using a prompter" mostly appears in vendor blogs, not user reviews. The real user pains are reliability, trust (billing, lost data) and voice-scroll stalls. Those are Undercue's strengths if it stays offline, has no subscription, and adds backups.

### 3.3 Scored ideas

Columns: **Value** to presenters; **Effort**; **Risk**; **Private?** ✅ = offline, no new permissions; ⚠ = needs something new (named), with a private alternative.

| # | Idea | Value | Effort | Risk | Private? |
|---|---|---|---|---|---|
| I1 | Estimated read time per section and whole run (from word count and your measured pace), plus a live "ahead/behind plan" indicator | High | S | Low | ✅ |
| I2 | Pace alerts and time-remaining warnings (quiet colour change, no sound) | High | S | Low | ✅ |
| I3 | Pronunciation and alias list for voice following ("TK-1001" ≈ "T K ten oh one", "TaskBoard" ≈ "task board"), so names and jargon stop stalling the follow | High | S–M | Low | ✅ |
| I4 | Rolling local backups (last 10 versions of each script) with "Restore previous version" | High | S | Low | ✅ |
| I5 | Clicker / presentation-remote support: map PgUp/PgDn/B/F5 from USB or Bluetooth clickers to Next/Prev/Hide | High | S | Low | ✅ (HID keyboard, no network) |
| I6 | Mirror mode (horizontal and vertical) for hardware prompters | Medium | S | Low | ✅ |
| I7 | Scroll speed in words per minute, typed as a number | Medium | S | Low | ✅ |
| I8 | Narrow reading column / max line length in Meeting Mode (less eye sweep) | Medium | S | Low | ✅ |
| I9 | Pause marks (`/`, `//`), emphasis and pronunciation notes in the editor, shown subtly in the prompter | High | M | Low | ✅ |
| I10 | Readability hints: long sentences, number-dense lines, tongue-twisters; deterministic and offline | Medium | S | Low | ✅ |
| I11 | User colour-coded cue types (e.g. "click", "wait for load", "ask audience") | Medium | M | Low | ✅ |
| I12 | Quick-answer palette for Q&A / tough questions: type to search reference sections (hotkey) | High | S–M | Low | ✅ |
| I13 | Searchable jump list across all sections | Medium | S | Low | ✅ |
| I14 | Second-screen presenter view (full prompter on a second monitor) | Medium | S | Low | ✅ |
| I15 | Phone remote | Medium | L | **High** | ⚠ Needs a LAN listener (open port, firewall prompt, pairing, IT may block). **Private alternative: I5 (clickers).** Not recommended. |
| I16 | Rehearsal mode with a post-run report: said vs script (skipped lines, ad-libs), pace per section, time per section, filler words | High | L | Medium | ⚠ Microphone (already used, opt-in). **No audio stored**: only aligned word statistics in memory, saved only on request. Fillers need adding "um/uh/like" to the rehearsal grammar. |
| I17 | Optional local audio recording of rehearsals | Low–Med | M | Medium | ⚠ Recording. If ever built: opt-in per run, saved only to a folder the user picks, never by default. Not recommended now; I16 covers the need. |
| I18 | Dyslexia-friendly and high-legibility fonts bundled (e.g. Atkinson Hyperlegible, OpenDyslexic; both SIL OFL, check before bundling) | Medium | S | Low | ✅ |
| I19 | High-contrast theme and Windows high-contrast (`forced-colors`) support | Medium | S | Low | ✅ |
| I20 | Screen-reader and keyboard-only audit of the editor and prompter (ARIA labels, focus order, no keyboard traps) | Medium | M | Low | ✅ |
| I21 | Crash recovery: restore the editor and prompter position after an unexpected exit | Medium | S | Low | ✅ |
| I22 | Library export/import (.zip of demo.json + source) for backup and moving PCs | High | M | Low | ⚠ Needs a save-file dialog (Tauri dialog plugin, MIT/Apache, new capability limited to user-chosen paths) |
| I23 | Word / PowerPoint (notes) / Markdown import (Stages 11–13) | High | M | Low | ✅ |
| I24 | First-run meeting check: walks through the two-device test per app and records locally "Teams, share screen, build 26300: verified by you" | High | M | Low | ✅ |
| I25 | Onboarding with a sample script and a 60-second tour | Medium | S | Low | ✅ |
| I26 | Settings presets: Meeting, Rehearsal, Hardware prompter, Accessibility | Medium | S | Low | ✅ |
| I27 | Cloud AI writing or AI eye-contact correction | Low | M–L | High | ⚠ Cloud and camera. **Private alternative:** the existing local Ollama assistant; camera placement (Meeting Mode). Not recommended. |
| I28 | Cloud sync across devices | Low | L | High | ⚠ Cloud and account. **Private alternative: I22.** Not recommended. |

### 3.4 Shortlist

**Top 5 quick wins**
1. **I1 + I2 read-time and pace/time alerts.** Presenters' biggest live worry after losing their place is running over, and this is pure arithmetic on data Undercue already has.
2. **I3 pronunciation and alias list.** Directly fixes the documented weak spot (product names and codes), which is also the top voice-scroll complaint in reviews.
3. **I4 rolling backups and restore.** Lost scripts are the most common complaint in competitor reviews; Undercue can promise never to lose your work.
4. **I5 clicker support.** A remote with no network, no pairing and no IT approval.
5. **I12 quick-answer palette.** Turns the existing reference sections into instant Q&A help during a live demo.

**Top 3 bigger features**
1. **I16 private rehearsal report.** Speaker-coach-style feedback with nothing leaving the PC and no audio kept. Microsoft's version sends speech to its cloud.
2. **I23 Word, PowerPoint (with notes) and Markdown import.** Most presenters' scripts already live in decks and documents; importing notes removes a copy-paste step.
3. **I24 first-run meeting check.** Turns the honest "OS accepted vs verified" distinction into a guided, recorded check per meeting app.

---

## 4. Risks and open questions for you

| # | Question or risk | Why it matters | Suggested default |
|---|---|---|---|
| Q1 | ~~Where does the project live?~~ **Resolved:** github.com/RyanCollins1992/Undercue. | — | — |
| Q2 | **Code signing route.** As an individual in Ireland you aren't eligible for Artifact Signing public trust (US/Canada only). Paid routes are out. | Unsigned builds trigger SmartScreen; Windows 11 Smart App Control blocks them | **Decided:** apply to the free SignPath Foundation programme (public repo, OSI licence, builds on GitHub Actions, approval per release; the publisher shown is "SignPath Foundation"). Until then, publish unsigned builds with checksums. The Microsoft Store is a later option. |
| Q3 | Is Smart App Control on for the laptops you'll present from? Does company AppLocker allow per-user installs? | May block Undercue entirely | Check `Windows Security → App & browser control` and ask IT; the MSI is the fallback. |
| Q4 | Docx: own minimal reader on `fflate` (one dependency) or `mammoth` (mature, 8 dependencies, past advisories)? | Dependency count vs edge-case coverage | `fflate` plus own reader. |
| Q5 | Speech engine: OK to spend time on the sherpa-onnx benchmark given the unclear model licences and a heavier build (emsdk or a native crate that downloads libraries at build time)? | It may end with "keep Vosk" | Do the quick wins first. Benchmark later, after confirming a model licence. |
| Q6 | Rehearsal report: are statistics-only reports (no audio) acceptable? Should reports be saved automatically or only on click? | Privacy promise | No audio ever; save only on click. |
| Q7 | WebView2: keep `skip` (no network, no size) or offer an IT build with `offlineInstaller` (+~127 MB)? | Machines without WebView2 won't start Undercue | Keep `skip`; document it. |
| Q8 | macOS: in or out of scope for this stage? | Untested, and protection is weak there | Out of scope. |
| Q9 | Phone remote: confirm it stays out (network listener) in favour of clicker support | Keeps Undercue network-free | Out. |
| Q10 | Responsible-use statement in the docs: Undercue is for the presenter's own notes, not for hiding assistance in interviews or exams, or evading proctoring or IT controls | Many "invisible overlay" apps market exactly that; Undercue shouldn't be confused with them | Add one paragraph to SCREEN_SHARING.md and the README. |
| Q11 | ~~Independently confirm the Vosk model hash~~ **Resolved:** matches two independent mirrors; committed in Stage 1. | — | — |

Other risks:
- **Real-meeting behaviour is still unverified.** Everything about Teams, Zoom, Meet and Webex rests on the checklist below. Never describe protection as guaranteed.
- Tauri transparent-window bugs (#15947, #16341) may need a workaround outside Undercue's control.
- `vosk-browser` is unmaintained. If WebView2 changes break it, voice following stops until an alternative is ready.

---

## 5. Manual test checklist for this Windows PC

Machine: Windows 11 Pro 26H2, build 26300 (Chrome and Edge use WGC capture here; repeat key rows on a Windows 10 or Windows 11 23H2 machine if you have one). For every capture row, record **Local status** (Undercue's chip) and **Remote view** (what a second device actually shows) separately. "Protected" only means Windows accepted the flag. Only the remote column proves anything.

Record: app versions, `winver` build, sharing option, and a photo of the remote screen for any failure.

| # | Scenario | Local status | Remote view (Pass/Fail/N/A) |
|---|---|---|---|
| 1 | Teams desktop: share **entire screen**: teleprompter absent | | |
| 2 | Teams desktop: share **one window** (not Undercue): absent | | |
| 3 | Zoom: share screen, capture mode **Auto**: absent | | |
| 4a | Zoom: **Capture with window filtering** | | |
| 4b | Zoom: **Advanced capture with window filtering** | | |
| 4c | Zoom: **Advanced capture without window filtering** | | |
| 4d | Zoom: **Legacy operating systems** | | |
| 4e | Zoom: **Secure share with window filtering** | | |
| 5 | Google Meet in Chrome: entire screen: absent | | |
| 6 | Google Meet in Edge: entire screen: absent | | |
| 7 | Webex: entire screen: absent | | |
| 7b | Discord desktop: entire screen: absent | | Pass (one call, reported by the other people in it) |
| 8 | Snipping Tool / PrtScn screenshot: absent | Seen by the owner: it disappears when a screenshot starts | n/a |
| 9 | Teams or Zoom **recording** of a shared screen: absent | | |
| 10 | Status chip says Protected; Settings detail shows no error code | Pass (Stage 5 build: affinity `0x11`, "Protected" text, no error code, no repeated notice) | n/a |
| 11 | Panic hotkey with Teams focused: hides instantly, shows again, script back | | n/a |
| 12 | Panic hotkey while the prompter page is busy (right after starting voice following) | | n/a |
| 13 | Take the panic hotkey in another app first: Undercue warns; main-window buttons work | | n/a |
| 14 | Click-through on: clicks reach Teams behind; Ctrl+Alt+T turns it off | | n/a |
| 15 | Webcam presets Left/Centre/Right on the laptop screen and an external monitor | | n/a |
| 16 | Two monitors at 100% and 150%: move Undercue between them; size correct; still Protected | | |
| 17 | Disconnect the monitor Undercue was on, reopen Meeting Mode: appears on the main display | | n/a |
| 18 | Resolutions 1366×768, 1920×1080, 2560×1440, 4K at 150–200% | | n/a |
| 19 | Restart Undercue: Meeting Mode reopens at the same place and size | | n/a |
| 20 | Sleep and wake with Meeting Mode open: on top, Protected, hotkeys work, not black | | |
| 21 | Voice following with laptop mic, USB headset, Bluetooth headset | | n/a |
| 22 | Voice following with Teams and Zoom using the same mic at the same time | | n/a |
| 23 | Voice following with background noise and different speakers/accents | | n/a |
| 24 | Switch Full / Prompts / Keys while voice following: place kept | | n/a |
| 25 | Resize and move during a meeting: readable, layout remembered | | n/a |
| **26** | **Start Undercue twice**: today, note what happens (expect a hotkey warning in the second copy); after Stage 2, the first window is focused and one process remains | | n/a |
| **27** | **Tray** (after Stage 7): Hide/Show, Turn off click-through, Quit all work with Teams full-screen | Pass without Teams (mouse and keyboard); Teams full-screen not tested | n/a |
| **28** | **Focus**: with Teams focused, Ctrl+Alt+H twice; Teams keeps focus; holding Space unmutes in Teams and does not pause Undercue | Pass with a stand-in window (3 rounds, typing and Space reached it); real Teams not tested | n/a |
| **29** | **Transparency**: toggle click-through 20 times, minimise/restore; the window never turns black or shows wallpaper | | |
| **30** | **Install**: per-user NSIS install without admin; note SmartScreen / Smart App Control behaviour; uninstall leaves nothing except what the uninstaller offers to delete | | n/a |
| **31** | **Offline**: Wi-Fi off; import a PDF (and a scanned one), present, voice follow; `Get-NetTCPConnection -OwningProcess (Get-Process undercue).Id` shows nothing (AI off) | | n/a |
| **32** | **Remote Desktop** into this PC and share: expect Undercue **visible** (DWM off), so the docs warning is correct | | |
| **33** | **Voice model load**: the microphone button starts listening (checks R13: the model `HEAD` request works under Tauri on Windows) | | n/a |
| **34** | **Large PDF import** (100+ MB) with Meeting Mode open: prompter stays responsive; panic hotkey instant (R3) | Pass: 190–250 ms during the import, same as idle | n/a |
| **35** | **Settings and prompter together**: change theme while moving the prompter; restart; both changes kept (R4) | | n/a |

---

## 6. Sources

Vault: `Programming Books/Speech and Language Processing.md` (background on speech recognition and WER; nothing Undercue-specific was found in the vault).

**Microsoft**
- SetWindowDisplayAffinity: https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-setwindowdisplayaffinity
- GetWindowDisplayAffinity: https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-getwindowdisplayaffinity
- Recall developer guidance: https://learn.microsoft.com/en-us/windows/apps/develop/windows-integration/recall/
- Desktop Duplication API: https://learn.microsoft.com/en-us/windows/win32/direct3ddxgi/desktop-dup-api
- WM_POWERBROADCAST: https://learn.microsoft.com/en-us/windows/win32/power/wm-powerbroadcast
- WM_DISPLAYCHANGE: https://learn.microsoft.com/en-us/windows/win32/gdi/wm-displaychange
- WM_DPICHANGED: https://learn.microsoft.com/en-us/windows/win32/hidpi/wm-dpichanged
- High-DPI desktop development: https://learn.microsoft.com/en-us/windows/win32/hidpi/high-dpi-desktop-application-development-on-windows
- RegisterHotKey: https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-registerhotkey
- SmartScreen reputation: https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation
- Artifact Signing overview / quickstart / FAQ: https://learn.microsoft.com/en-us/azure/artifact-signing/overview · https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart · https://learn.microsoft.com/en-us/azure/artifact-signing/faq
- Artifact Signing pricing: https://azure.microsoft.com/en-us/pricing/details/artifact-signing/
- App Control: code signing guidance: https://learn.microsoft.com/en-us/windows/security/application-security/application-control/app-control-for-business/deployment/use-code-signing-for-better-control-and-protection
- AppLocker overview: https://learn.microsoft.com/en-us/windows/security/application-security/application-control/app-control-for-business/applocker/applocker-overview
- PowerPoint Presenter View: https://support.microsoft.com/en-us/topic/4de90e28-487e-435c-9401-eb49a3801257
- PowerPoint Speaker Coach: https://support.microsoft.com/en-us/topic/cd7fc941-5c3b-498c-a225-83ef3f64f07b
- Teams Speaker Coach: https://support.microsoft.com/en-gb/office/improve-your-presenting-skills-with-teams-meeting-coach-b9dad791-9f8e-4960-a029-38959cc50755

**Apple / Google / Zoom**
- Keynote present, rehearse, remote: https://support.apple.com/guide/keynote/present-on-your-mac-tan72233051/mac · https://support.apple.com/guide/keynote/rehearse-on-your-mac-tan1cb6ca7a3/mac · https://support.apple.com/guide/keynote/use-a-remote-tan85f5c958c/mac
- Google Vids recording studio / teleprompter: https://support.google.com/docs/answer/14955648 · https://support.google.com/a/users/answer/14907575
- Zoom advanced screen sharing settings: https://support.zoom.com/hc/en/article?id=zm_kb&sysparm_article=KB0063824
- macOS (secondary, Apple wording not verified): https://github.com/tauri-apps/tauri/issues/14200 · https://github.com/electron/electron/issues/48258

**Chromium / WebRTC**
- https://chromium.googlesource.com/chromium/src/+/main/content/browser/media/capture/desktop_capture_device.cc
- https://webrtc.googlesource.com/src/+/refs/heads/main/modules/desktop_capture/desktop_capture_options.h

**Security research**
- IOActive, "The DRM Flag That Isn't DRM": https://www.ioactive.com/the-drm-flag-that-isnt-drm/
- IOActive, "Signal Windows Desktop: contentProtection Bypass": https://www.ioactive.com/signal-windows-desktop-contentprotection-bypass

**Tauri**
- Single instance: https://v2.tauri.app/plugin/single-instance/ · licence: https://github.com/tauri-apps/plugins-workspace/tree/v2/plugins/single-instance
- System tray: https://v2.tauri.app/learn/system-tray/
- Windows signing: https://v2.tauri.app/distribute/sign/windows/
- Windows installer: https://v2.tauri.app/distribute/windows-installer/
- Calling Rust (sync commands on the main thread): https://v2.tauri.app/develop/calling-rust/
- WebviewWindowBuilder / Window / RunEvent: https://docs.rs/tauri/latest/tauri/webview/struct.WebviewWindowBuilder.html · https://docs.rs/tauri/latest/tauri/window/struct.Window.html · https://docs.rs/tauri/latest/tauri/enum.RunEvent.html
- Tao message hook: https://docs.rs/tao/latest/x86_64-pc-windows-msvc/tao/platform/windows/trait.EventLoopBuilderExtWindows.html
- Issues: tao #1234 (always on top) https://github.com/tauri-apps/tao/issues/1234 · tao #1297 (mixed DPI) https://github.com/tauri-apps/tao/issues/1297 · tauri #15947 https://github.com/tauri-apps/tauri/issues/15947 · tauri #16341 https://github.com/tauri-apps/tauri/issues/16341

**Speech**
- sherpa-onnx: https://github.com/k2-fsa/sherpa-onnx · releases https://github.com/k2-fsa/sherpa-onnx/releases · WASM https://k2-fsa.github.io/sherpa/onnx/wasm/index.html · streaming models https://k2-fsa.github.io/sherpa/onnx/pretrained_models/online-transducer/zipformer-transducer-models.html · hotwords https://k2-fsa.github.io/sherpa/onnx/hotwords/index.html · Rust https://k2-fsa.github.io/sherpa/onnx/rust-api/install.html
- vosk-browser: https://github.com/ccoreilly/vosk-browser
- Vosk models: https://alphacephei.com/vosk/models

**Import libraries**
- mammoth: https://github.com/mwilliamson/mammoth.js · advisories https://github.com/advisories/GHSA-rmjr-87wv-gf87 · https://github.com/advisories/GHSA-89qm-22qm-xf5h · https://github.com/advisories/GHSA-fp33-4hh4-xjj5
- fflate: https://github.com/101arrowz/fflate
- jszip: https://github.com/Stuk/jszip
- pptxtojson: https://github.com/pipipi-pikachu/pptxtojson · officeParser: https://github.com/harshankur/officeParser
- markdown-it: https://github.com/markdown-it/markdown-it · marked: https://github.com/markedjs/marked · micromark: https://github.com/micromark/micromark

**Competitors and user feedback**
- PromptSmart: https://promptsmart.com · https://promptsmart.com/pricing.html
- Speakflow: https://speakflow.com/pricing
- BIGVU: https://bigvu.tv/pricing/ · https://apps.apple.com/us/app/teleprompter-captions-bigvu/id1124958568
- Teleprompter.com: https://teleprompter.com/pricing · https://apps.apple.com/us/app/teleprompter-com/id1420515755
- CuePrompter: https://cueprompter.com
- Mac notch prompters: https://www.notchie.app/ · https://apps.apple.com/us/app/notchie/id6756745307?mt=12 · https://notchprompter.com/ · https://www.notchscript.com/
- App Store review feeds: https://itunes.apple.com/us/rss/customerreviews/page=1/id=1124958568/sortBy=mostRecent/json (and the same for 1420515755, 1526733375, 6756745307; mostRecent and mostHelpful)
- Hacker News: https://news.ycombinator.com/item?id=41904158 · https://news.ycombinator.com/item?id=40168386

Research limits: Reddit couldn't be fetched; Apple's forum and docs pages couldn't be read; Teams, Webex and pre-24H2 Chromium capture methods weren't found in primary sources; "Teleprompter Premium", "Presentation Prompter" and Zoom coaching features weren't found.
