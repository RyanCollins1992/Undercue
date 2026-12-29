# Voice following

Voice following listens to you through the microphone and keeps your place in the **speaking script** as you talk. Words you have said fade, the next few words are highlighted, and the current line stays in view. When you reach the end of a section, the **Next** button glows and the strip says *"End of section. Press Next"*.

**It never changes section by itself.** Moving on is always your decision (Next button or Ctrl + Alt + PgDn). That protects you when you ad-lib, take a question or skip ahead.

## Turning it on

1. In the teleprompter, click the **microphone** button (footer in expanded mode, header in compact mode), or press **Ctrl + Alt + V**.
2. The first time, Undercue explains what it does. Click **Start listening**.
3. A red dot and a strip above the footer show that Undercue is listening. If "Show what Undercue hears" is on (Display panel), the strip shows the last words recognised, which is useful while rehearsing.
4. Click the microphone again, press Ctrl + Alt + V, or hide the teleprompter to stop. The microphone is released immediately.

**Pause:** Ctrl + Alt + P pauses following while you keep talking, e.g. to answer a question. Resume and Undercue carries on from where you were, ignoring what was said while paused.

Auto-scroll is switched off while voice following is on. Auto-scroll has its own optional *pause when I stop talking*, which uses microphone volume only (see the user guide). Scrolling by hand always wins: Undercue waits a few seconds before it scrolls again.

## How it works

| Step | Where it runs |
|---|---|
| Microphone audio (Web Audio, mono) | Teleprompter window, in memory only |
| Speech recognition: Vosk / Kaldi compiled to WebAssembly, English model `vosk-model-small-en-us-0.15` | A worker inside the app, using files bundled in the installer |
| Vocabulary limited to the words of the current section | Makes recognition much more accurate for your script |
| Matching heard words to your script (`src/lib/voice/align.ts`) | Needs several words in a row to agree before it moves. It follows small skips, needs stronger evidence for big jumps and the most evidence for going backwards. ▸ action cues are ignored because they aren't spoken |

Audio is **never recorded, saved or sent anywhere**. The recognised words are kept in memory only, for the "heard" strip and position tracking, and are discarded when you stop. Once Undercue has followed you for a minute it saves one number, your speaking pace in words a minute, to estimate how long scripts take.

## Permissions and privacy

- Microphone access is granted **only to the teleprompter window** (`on_permission_request` in `src-tauri/src/lib.rs`). Camera, location, notifications and every other web permission are **always denied** for all windows.
- Undercue only opens the microphone when you turn on voice following, or auto-scroll with *pause when I stop talking*, and never while the teleprompter is hidden. Windows shows its microphone-in-use icon in the taskbar while it's in use.
- Windows must allow desktop apps to use the microphone: **Settings → Privacy & security → Microphone → Let desktop apps access your microphone**. On a managed laptop this may be controlled by IT. If it is blocked, Undercue shows a clear message and the rest of the app works as normal.
- Teams and Undercue can use the same microphone at the same time (Windows shared audio mode).
- On first use, the Vosk engine caches the unpacked model (about 40 MB) in the app's own WebView storage under `%LOCALAPPDATA%\io.github.ryancollins1992.undercue\EBWebView` so it starts faster next time. It is removed with the app data.

## Accuracy and limits

- Choose the microphone in the teleprompter's display settings (⚙ in Meeting Mode). A headset works best. If the chosen microphone is missing when you start, Undercue uses the system default.
- **If the microphone is unplugged while Undercue is listening**, it stops, keeps your place and says so. Undercue doesn't switch to another microphone by itself (with *System default* chosen, Windows may). Click the microphone button to carry on. Auto-scroll with *pause when I stop talking* pauses, so the script can't start moving while you're silent. **Resume** scrolls on without the microphone, and the microphone button beside it tries the microphone again. If that fails, the script stays paused.
- If you step away from the script (a question, an aside), the strip says **Off script** and Undercue holds your place until you come back to it.
- The strip shows your pace through the script in words per minute.
- It works in all three script views (full, smart prompts, keywords). In the short views the line for the paragraph you are speaking is highlighted.
- `tests/voice-bench.test.ts` simulates presenters (misheard and dropped words, skipped sentences, asides, interruptions that contain script words, repeated phrases, re-reading). In every scenario the position never ran ahead of the speaker. Run it with `npx vitest run tests/voice-bench.test.ts --silent=false` to see the table. See [RESEARCH.md](RESEARCH.md) for the plan to compare sherpa-onnx with the same harness.
- Product names, code identifiers and numbers (e.g. "TaskBoard", "TK-1001", "2024.1") are often not in the model's vocabulary. Undercue skips over them and keeps following on the surrounding words.
- It follows **English** only (US model; it works with Irish and UK accents but should be rehearsed).
- If it loses your place, keep reading. It picks you up again after a few words. You can also scroll by hand.
- It follows the **speaking script** field only. Sections that have no script (talking points only) are not followed.

## Building with or without voice

The English model (about 40 MB) is **downloaded at build time only** by `scripts/copy-assets.mjs`, from <https://alphacephei.com/vosk/models/>, and bundled into the installer. It is checked against the SHA-256 in `scripts/vosk-model.sha256`, which is committed in the repository. That checksum was confirmed against two independent mirrors of the same file.

- To build offline, download `vosk-model-small-en-us-0.15.zip` yourself and set `CUE_VOSK_MODEL_FILE=C:\path\to\vosk-model-small-en-us-0.15.zip`. It is checked against the same checksum. For a repacked `.tar.gz`, also set `CUE_VOSK_MODEL_SHA256` to its checksum.
- If the model can't be obtained, the build still succeeds. The microphone button then shows *"The offline speech model is not included in this build."* Release builds set `CUE_REQUIRE_VOICE=1`, which stops the build instead.

## What was tested

Tested in Chromium (the same engine as WebView2) under Undercue's production security policy, with all external network requests blocked. A synthetic voice (espeak-ng) played the Opening and Part 1 scripts of a real demo plan through a fake microphone. Undercue followed both sections to the end and made the Next button glow. It never changed section, and it skipped the ▸ cue lines in Part 1.

The pipeline test used a similar Vosk English model available offline in the build environment, because the official model's download site was not reachable there. The owner has since used it once on Windows 11 with the official model, a real headset and their own voice, and it followed. **Not yet tested:** other voices, accents and microphones, a full run, and the Windows microphone permission flow. Rehearse with it before relying on it live.
