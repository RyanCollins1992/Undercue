# Research: related projects

This report covers five repositories reviewed for Meeting Mode. **No code was copied from any of them.** Undercue uses only ideas, and the Tauri plugins it already depends on.

| Repository | Licence | Can Undercue reuse code? | What we took |
|---|---|---|---|
| [sobol-sudo/tauri-overlay-demo](https://github.com/sobol-sudo/tauri-overlay-demo) | **None stated** (no LICENSE file found) | **No.** Without a licence the code is all-rights-reserved | Ideas only (below) |
| [k2-fsa/sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) | Apache-2.0 | Yes (compatible with Undercue's MIT licence; keep the NOTICE) | Candidate speech engine to benchmark next |
| [ggml-org/whisper.cpp](https://github.com/ggml-org/whisper.cpp) | MIT | Yes | Not a good fit for live following (see below) |
| [tauri-apps/plugins-workspace](https://github.com/tauri-apps/plugins-workspace) | MIT or Apache-2.0 | Yes (already uses `global-shortcut` from here) | Considered `window-state`, `positioner`, `single-instance` |
| [CapSoftware/Cap](https://github.com/CapSoftware/Cap) | AGPL-3.0, except the `cap-camera*` and `scap-*` crates (MIT) | **Not the AGPL parts:** they would force Undercue to be AGPL. The MIT crates are allowed but not needed | Background on capture APIs only |

## Native window management and overlay

**tauri-overlay-demo** is a small Tauri 2 overlay (always on top, transparent, global shortcut, click-through, capture protection, tray icon). It has no licence, so we reused no code. Its design choices confirmed or shaped ours:

- **Click-through must always be escapable.** Toggle it from a global hotkey, and clear it whenever the window is summoned. Undercue does both, and goes one step further: click-through cannot be switched on unless its hotkey actually registered.
- **One code path for every way of changing state** (hotkey, button, tray), so the window, the stored flag and the UI never disagree. Undercue does this in `src-tauri/src/safety.rs`: hotkeys, the prompter's buttons and the main window's bar all call the same native functions.
- **Native-side hotkeys.** Registering the panic hotkey in Rust means it works even when the web page is busy.
- It uses Tauri's built-in `set_content_protected`. Undercue uses that on macOS. On Windows Undercue keeps its own call, because it also checks the window handle, reads the result back, reports error codes, and falls back to masking.

**plugins-workspace:**
- `window-state` would save and restore window positions automatically. Undercue already does this, with per-mode layouts (normal, compact, Meeting Mode) and an "is it still on a connected monitor?" check. Adding the plugin would *add* a dependency without removing code, so it was not adopted.
- `positioner` offers fixed spots (top-centre, tray-relative). Undercue needs "under the webcam of a chosen monitor, with a margin", which takes about 15 lines (`src/lib/placement.ts`, unit tested), so it was not adopted.
- `single-instance` **is now used** (Stage 2 in [PLAN.md](PLAN.md)): two copies of Undercue running at once would compete for the same hotkeys.

## Screen-capture protection

- **Windows:** `SetWindowDisplayAffinity(WDA_EXCLUDEFROMCAPTURE)` is the documented, supported method (Windows 10 2004+). Earlier Windows treats it as `WDA_MONITOR` (a black box). It only works on top-level windows owned by the calling process, so Undercue now checks both before calling it.
- **macOS:** `NSWindow.sharingType = .none` was the standard method. Developers report it no longer keeps windows out of ScreenCaptureKit captures on macOS 15+. When asked, Apple DTS answered that there is currently no public API for preventing screen capture. Undercue therefore reports macOS protection as **Limited** and does not use private APIs.
- **Cap** is a screen recorder (the capturing side), useful for understanding ScreenCaptureKit and Windows Graphics Capture. Most of it is AGPL, which is incompatible with shipping inside Undercue, and Undercue has no need to capture the screen. Capturing the screen to "self-verify" protection would also look like spyware to IT, so Undercue deliberately doesn't do it. Verification is a manual, two-device test.

## Speech recognition

The requirement is word-level, low-latency streaming that keeps up with a presenter, fully offline, inside WebView2.

| | Vosk (current) | sherpa-onnx streaming Zipformer | whisper.cpp |
|---|---|---|---|
| Licence | Apache-2.0 | Apache-2.0 | MIT |
| Streaming | True streaming, partial results | True streaming (transducer) | Re-transcribes a sliding window (the `stream` example updates every 0.5 s over ~5 s of audio) |
| Restrict to script vocabulary | Yes (grammar). Undercue uses this | Hotwords / contextual biasing (boost, not restrict; modified beam search only) | Prompt biasing only |
| Runs in the webview | Yes (WebAssembly worker, today) | Yes (official WebAssembly builds) | Yes (`stream.wasm`) but heavy |
| English model size | ~40 MB small model | ~20M-parameter small streaming model | tiny 75 MiB, base 142 MiB (≈270–390 MB RAM) |
| Expected accuracy | Good for read speech, weaker with accents and noise | Generally more accurate than Kaldi-era small models | Most robust to accents and noise, but latency and CPU are the problem for live following |

**Decision:** keep Vosk. Undercue's following algorithm already tolerates misrecognition well: the benchmark below follows to within one word with 15% of words misheard and 8% dropped. Make **sherpa-onnx** the first candidate to compare, with the same harness plus real recorded audio:

1. Record 10–15 minutes of real rehearsals (several voices and accents, a laptop mic and a headset, with background noise), with consent, and keep them out of the repo.
2. Run both engines over the recordings and feed their output through `Follower`.
3. Compare: words ahead of the speaker (must be ≤ 2), lag at section end, time to first match, CPU, and memory.
4. Switch only if sherpa-onnx is clearly better on accented or noisy audio with no regression in "never ahead".

whisper.cpp is better suited to a later *rehearsal review* feature (transcribe a practice run and compare it with the script) than to live following.

## Voice-following behaviours investigated

| Behaviour | How Undercue handles it now | Evidence |
|---|---|---|
| Pause detection | Volume-based speech gate (adaptive noise floor) for auto-scroll; voice following holds still when nothing matches | `tests/voice.test.ts` (SpeechGate) |
| Pace adaptation | Shows your pace (words per minute) through the script. Following itself needs no pace setting because it moves on what you say | Measured 151 wpm for 150 wpm synthetic speech |
| Skipped sentences | Followed. Bigger jumps need more matching words | benchmark: "skipped a sentence" |
| Off-script / asides | Holds position and shows "Off script", then picks up when you return | benchmark: "ad-lib then resume" |
| Interruptions containing script words | A forward jump must end on a content word, so "the claim… the policy" can't pull it ahead (this was found and fixed by the benchmark: it previously jumped 7 words) | benchmark: "interruption" |
| Repeated words and phrases | Closest match wins, with a distance penalty. Never moves back by a single word | benchmark: "repeated phrases" |
| Returning after interruptions | Pause clears what was heard, so nothing said during the pause can move the position | `useVoiceFollow.setPaused` |
| Background noise | Echo cancellation, noise suppression and auto gain from the browser, plus a grammar limited to the section's words | Manual test needed (matrix #23) |
| Accents | Limited by the small Vosk model | Manual test needed; sherpa-onnx comparison |
| Microphone selection | Per-user choice, falling back to the default if unplugged | Meeting layout panel |
| Never jumping randomly | It never changes section. Jumps need evidence that grows with distance, and backward moves need the most | All benchmark scenarios: words ahead of speaker ≤ 1 |
