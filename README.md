# Cue — floating presenter teleprompter

Cue turns a demonstration-plan PDF into a presenter script and shows it in a small, always-on-top window while you demonstrate software over Microsoft Teams.

- **Reusable.** Import any PDF. Cue adapts to however many sections it has (3, 5, 7 or more) and keeps every demonstration in a local library.
- **Presenter-friendly.** Each section is split into *Speaking script*, *Demonstration actions*, *Key talking points*, *Important reminders* and *Transition*, which you can edit with rich text.
- **Discreet.** A floating window with compact and expanded modes, three display modes (Focus, Presenter, Full Notes), progress tracker, timer, auto-scroll and configurable hotkeys.
- **AI assistant (opt-in).** Turns a section's notes into words to say, or suggests a transition. It uses a free model on your own computer (Ollama) or a copy-prompt workflow. Every suggestion is fact-checked against your notes and only applied when you approve it. See [docs/AI_ASSISTANT.md](docs/AI_ASSISTANT.md).
- **Meeting Mode.** One click from a script card. It opens a compact, always-on-top prompter under your webcam for Teams, Zoom, Meet or Webex, with capture protection where the OS supports it, a panic hide hotkey that works while the meeting app has focus, optional click-through, and its own remembered layout. Script views: full script, smart prompts or keywords. See [docs/MEETING_MODE.md](docs/MEETING_MODE.md).
- **Voice following (opt-in). Cue can listen through your microphone and keep your place in the script, entirely offline. It never changes section for you. See [docs/VOICE.md](docs/VOICE.md).
- **Private and offline.** No internet access, cloud AI services, telemetry or account. The optional AI assistant only talks to a model on your own computer. Everything stays in your Windows user profile.

## Quick start

| I want to… | Read |
|---|---|
| Use the app | [docs/USER_GUIDE.md](docs/USER_GUIDE.md) |
| Build or install it | [docs/BUILD_AND_INSTALL.md](docs/BUILD_AND_INSTALL.md) |
| Present over Teams without the audience seeing Cue | [docs/SCREEN_SHARING.md](docs/SCREEN_SHARING.md) |
| Use voice following | [docs/VOICE.md](docs/VOICE.md) |
| Use the AI assistant | [docs/AI_ASSISTANT.md](docs/AI_ASSISTANT.md) |
| Review security, data and permissions (for IT) | [docs/SECURITY.md](docs/SECURITY.md) |
| See every dependency | [docs/DEPENDENCIES.md](docs/DEPENDENCIES.md) |
| See what was tested | [docs/TESTING.md](docs/TESTING.md) |
| See what is planned next | [docs/PLAN.md](docs/PLAN.md) |

## How it works

```
PDF ──► pdf.js (bundled) ──► lines with font size / bold / position
          │  no text layer? ──► Tesseract OCR (bundled, offline)
          ▼
   structure.ts  ── title, section headings, paragraphs, lists, tables
          ▼
   script.ts     ── Script / Actions / Key points / Reminders / Transition
          │         (rule-based; reorganises the author's words, never adds facts;
          │          flags anything unclear for review)
          ▼
   Editor (TipTap) ──► demo.json in your app data folder (source.pdf kept separately)
          ▼
   Floating teleprompter window (Tauri, always on top, excluded from capture)
          ▲
   optional: microphone ──► Vosk speech engine (bundled, offline) ──► align.ts keeps your place
```

Conversion is deterministic and rule-based. There is no language model, so Cue does not reword your plan creatively. It reorganises the plan's own words into presenter notes. For example, it pulls "Say:" text and quoted lines into the script, turns "Do / You should see / Say / How it works" tables into ordered steps, and converts "Explain that X" into "X". Where it is unsure, it adds a review flag instead of guessing.

## Project layout

```
src/                 React + TypeScript UI
  lib/pdf/           PDF extraction, structure detection, script generation (pure, unit-tested)
  lib/ai/            AI assistant: prompt, validator, fact check, injection guard (pure, unit-tested)
  lib/voice/         voice following: script alignment (pure, unit-tested) and offline speech engine
  lib/               storage, events, sanitiser, shortcuts, importer
  screens/           library, editor, settings
  prompter/          floating teleprompter window
src-tauri/           Rust: local storage commands, capture exclusion, app setup
tests/               unit tests + sample PDFs (tests/fixtures) + end-to-end test (tests/e2e)
scripts/             asset copy script, fixture generator
docs/                user, build, security, dependency and testing documentation
```

## Licence

MIT for Cue's own code. Third-party components keep their own licences (see [docs/DEPENDENCIES.md](docs/DEPENDENCIES.md)).
