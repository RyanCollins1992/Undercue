# Undercue

A free, offline teleprompter for Windows. Undercue keeps your script in a small window that stays on top of everything else, so you can speak without losing your place: on a video call, in a talk or lesson, on a podcast, during a toast, while recording a video, or while demonstrating software.

It has no account, no subscription and no internet connection. Your scripts stay on your computer.

## What it does

- **Bring your own script.** Start from a blank script, or import a PDF, Word, PowerPoint, text or Markdown file (scanned PDFs are read with offline text recognition). Undercue splits it into sections and keeps everything in a local library.
- **Sections that help when you're live.** Each section can hold the words to say, on-screen steps, key points, reminders and a transition. Fill in only what you need.
- **A window that stays out of the way.** Compact and expanded layouts; Focus, Presenter and Full Notes views; progress, a timer, auto-scroll and your own hotkeys.
- **Meeting Mode.** A compact prompter under your webcam for Teams, Zoom, Google Meet or Webex. It can ask Windows to keep the window out of screen sharing, has a panic hotkey that hides it instantly even while the meeting app has focus, and remembers where you put it. See [docs/MEETING_MODE.md](docs/MEETING_MODE.md).
- **Voice following (optional).** Undercue can listen through your microphone and keep your place as you speak, entirely on your computer. No audio is recorded or sent anywhere. See [docs/VOICE.md](docs/VOICE.md).
- **AI help (optional).** Turns a section's notes into words to say, using a free model on your own computer (Ollama) or a copy-and-paste workflow. Every suggestion is checked against your notes and is only used if you accept it. See [docs/AI_ASSISTANT.md](docs/AI_ASSISTANT.md).

## About screen-sharing protection

Undercue asks Windows to leave its window out of screen captures. Windows usually accepts, and Undercue shows you what Windows reported. That is not a guarantee: each meeting app captures the screen in its own way, and some setups (remote desktop, virtual machines, older Windows versions) don't honour the request. Before relying on it, check from a second device what your audience actually sees. [docs/SCREEN_SHARING.md](docs/SCREEN_SHARING.md) explains how.

## Getting Undercue

There is no signed release yet. For now you can build the installer yourself, either on GitHub (no tools needed on your computer) or on Windows. See [docs/BUILD_AND_INSTALL.md](docs/BUILD_AND_INSTALL.md). Unsigned builds show a Windows SmartScreen warning.

## Guides

| I want to… | Read |
|---|---|
| Use the app | [docs/USER_GUIDE.md](docs/USER_GUIDE.md) |
| Build or install it | [docs/BUILD_AND_INSTALL.md](docs/BUILD_AND_INSTALL.md) |
| Share my screen without the audience seeing Undercue | [docs/SCREEN_SHARING.md](docs/SCREEN_SHARING.md) |
| Use voice following | [docs/VOICE.md](docs/VOICE.md) |
| Use the AI assistant | [docs/AI_ASSISTANT.md](docs/AI_ASSISTANT.md) |
| Check security, data and permissions (for IT) | [docs/SECURITY.md](docs/SECURITY.md) |
| See every dependency | [docs/DEPENDENCIES.md](docs/DEPENDENCIES.md) |
| See what was tested | [docs/TESTING.md](docs/TESTING.md) |
| Know the rules every change must follow | [docs/golden-rules.md](docs/golden-rules.md) |
| See what is planned next | [docs/PLAN.md](docs/PLAN.md) |

## How it works

```
PDF ──► pdf.js (bundled) ──► lines with font size / bold / position
          │  no text layer? ──► Tesseract OCR (bundled, offline)
          │  (Word ──► docx.ts, PowerPoint ──► pptx.ts, text and Markdown files ──► markdown.ts:
          │   they find the same things)
          ▼
   structure.ts  ── title, section headings, paragraphs, lists, tables
          ▼
   script.ts     ── Script / Actions / Key points / Reminders / Transition
          │         (rule-based; reorganises the author's words, never adds facts;
          │          flags anything unclear for review)
          ▼
   Editor (TipTap) ──► demo.json in your app data folder (the original file is kept separately)
          ▼
   Floating teleprompter window (Tauri, always on top, asks to be excluded from capture)
          ▲
   optional: microphone ──► Vosk speech engine (bundled, offline) ──► align.ts keeps your place
```

Importing is rule-based. There is no language model involved, so Undercue doesn't reword your text. It reorganises the document's own words into presenter notes: for example, it pulls "Say:" lines and quoted lines into the script, turns step tables into ordered steps, and turns "Explain that X" into "X". Where it isn't sure, it adds a note for you to review instead of guessing.

## Project layout

```
src/                 React + TypeScript UI
  lib/pdf/           PDF extraction, structure detection, script generation (pure, unit-tested)
  lib/office/        Word documents and PowerPoint slides: the same structure as a PDF (pure, unit-tested)
  lib/text/          text and Markdown files: the same structure as a PDF (pure, unit-tested)
  lib/ai/            AI assistant: prompt, validator, fact check, injection guard (pure, unit-tested)
  lib/voice/         voice following: script alignment (pure, unit-tested) and offline speech engine
  lib/               storage, events, sanitiser, shortcuts, importer
  screens/           library, editor, settings
  prompter/          floating teleprompter window
src-tauri/           Rust: storage, safety hotkeys, screen-capture protection, tray icon, local AI connection, windows
tests/               unit tests + sample files (tests/fixtures) + end-to-end tests of the real app (tests/e2e)
scripts/             asset copy and speech-model checks, fixture generator
docs/                user, build, security, dependency and testing documentation
```

## Licence

MIT for Undercue's own code. Third-party components keep their own licences (see [docs/DEPENDENCIES.md](docs/DEPENDENCIES.md)).
