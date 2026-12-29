# Architecture

How Undercue's parts connect, taken from the code. Special words are explained in the [glossary](../GLOSSARY.md). Privacy details are in [SECURITY.md](SECURITY.md).

```mermaid
flowchart TB
  user(["You"])

  subgraph pc["Your computer"]
    file["PDF, Word, PowerPoint, text or Markdown<br/>file you choose"]
    mic["Microphone"]
    ai["Local AI program, such as Ollama<br/>(optional)"]

    subgraph app["Undercue"]
      main["Main window<br/>library, editor, Settings,<br/>import, AI assistant"]
      prompter["Teleprompter window<br/>presenting, voice following"]
      native["Native code (Rust)<br/>files, hotkeys, tray icon,<br/>capture protection, AI gateway"]
    end

    store[("App data folder<br/>scripts, original files,<br/>settings, AI log")]
    windows["Windows"]
    meeting["Your meeting app"]
  end

  others(["People in your call"])
  tool["AI tool of your choice<br/>(may be online)"]

  file --> main
  mic -->|"only when switched on"| prompter
  main <-->|"allowed commands and events"| native
  prompter <-->|"allowed commands and events"| native
  native <--> store
  native -->|"hotkeys, always on top,<br/>asks to be left out of screen capture"| windows
  windows -->|"screen you share"| meeting
  meeting -.->|"teleprompter hidden?<br/>seen to work on Discord only"| others
  native <-->|"this computer only, off by default"| ai
  main <-.->|"Copy prompt, and the reply"| user
  user <-.->|"you copy and paste"| tool
```

Dotted lines are the ways your words can leave the computer.

## The parts

- **Main window** (`src/App.tsx`, `src/screens/`): manages scripts and settings. It also makes scripts from PDFs, with text recognition for scanned pages (`src/lib/importer.ts`, `src/lib/pdf/`), from Word documents and PowerPoint presentations (`src/lib/office/`), and from text and Markdown files (`src/lib/text/`), and runs the AI assistant (`src/lib/ai/`).
- **Teleprompter window** (`src/prompter/`): shows a script, saves your place, compares the timer with your planned minutes (`src/lib/readTime.ts`), and searches your Reference sections (`src/lib/answers.ts`). Speech recognition runs here (`src/lib/voice/`), from files built into the app. If the microphone goes away, it is released and the presenter is told; no other microphone is opened until they ask.
- **Native code** (`src-tauri/src/`): the only part that touches script files, hotkeys or the AI connection.
  - `lib.rs`: start-up, one copy at a time, quitting, and web permissions (only the teleprompter may use the microphone)
  - `storage.rs`: scripts, the original files and settings
  - `versions.rs`: earlier versions of each script
  - `safety.rs`: hotkeys, hiding, click-through, staying on top, and lending the keyboard to quick answers
  - `capture.rs`: capture protection
  - `tray.rs`: the icon next to the clock
  - `ai.rs` and `local_model.rs`: the AI connection
  - `navigation.rs`: opens the teleprompter and keeps windows on Undercue's own pages
- **Between them:** a window can call only the commands listed for it in `src-tauri/capabilities/`. The teleprompter can read scripts and change settings, but can't list, save or delete scripts, or use the AI. The windows tell each other about changes with events (`src/lib/events.ts`), which stay inside the app.

## Where things are stored

Everything is in one folder, `%LOCALAPPDATA%\<identifier>\`, where the identifier is the one in `src-tauri/tauri.conf.json`. It is not encrypted by Undercue.

| File | What it holds |
|---|---|
| `demos\<id>\demo.json` | one script |
| `demos\<id>\versions\` | up to ten earlier versions of it |
| `demos\<id>\source.pdf`, `source.docx`, `source.pptx`, `source.txt` or `source.md` | an exact copy of the file last imported or attached, if any |
| `prefs.json` | settings, window positions and your place in each script |
| `ai-log.jsonl` | AI timings and results. It holds the text only if you turn that on. Past 2 MB it moves to `ai-log.1.jsonl`, replacing the last one |
| `EBWebView\` | WebView2's own files, including the unpacked speech model |

Scripts and settings each have a backup beside them (`.bak`), and a damaged file is kept as `*.damaged.json`.

## What leaves the computer

**Undercue itself sends nothing to the internet.** The pages are set up to have no route to any network (except when running from source with `tauri dev`), and native code connects only to an AI program on this computer, if you turn that on. The cases to know about:

- **Copy prompt:** if you paste the prompt into an online AI tool, your notes go to that tool. The prompt also stays on the Windows clipboard, where other programs can read it.
- **A local AI program** is separate software. Undercue refuses cloud models it can recognise, but can't control what that program does with the text.
- **Your meeting app** sends your shared screen to other people. Undercue asks Windows to leave the teleprompter out. That worked in one real call on Discord. Other meeting apps are **not yet tested**, and it is never guaranteed: see [SCREEN_SHARING.md](SCREEN_SHARING.md) for how to check. The main window has no such protection, so a script open there is visible if you share it.
- **Building Undercue** (not using it) downloads its packages and the speech model.

## Planned, not built yet

- Rehearsal reports and a first-run meeting check.
- Signed installers.

See [PLAN.md](PLAN.md) for the full list.
