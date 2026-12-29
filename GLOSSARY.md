# Glossary

Words with a special meaning in Undercue. Names in `code` are what the code uses. For how the parts connect, see [docs/architecture.md](docs/architecture.md).

## Scripts

- **Script** (`Demo` in the code): everything for one talk, made of sections. The code, file names and commands say "demo".
- **Section** (`Section`): one part of a script. Its kind is Opening (`intro`), Main (`main`), Closing (`conclusion`) or Reference (`reference`).
- **Speaking script** (`section.script`): the words to say in one section. Not the same as a script, which is the whole talk.
- **Actions, key talking points, reminders, transition**: a section's other four fields. A transition is how you move into the next section.
- **Action cue** (`<h3>` in the saved text; the editor calls it **▸ Cue**): a line inside the speaking script for something to do, not say. Voice following skips it.
- **Run-through**: the sections you present in order, so every kind except Reference.
- **Planned minutes** (`section.minutes`): how long you mean to spend on a section.
- **Speaking pace** (`prompter.pace`): words a minute, used for time estimates. You set it, or voice following measures it.
- **Reading time**: an estimate of how long a section takes to say, from its words and your speaking pace. Action cues aren't counted.
- **Ahead or behind** (`talkClock`): the timer compared with the planned minutes of the sections so far. It uses reading time for sections with no plan.
- **Reference section**: notes kept to hand, such as a cheat sheet. Opening one doesn't change your place.
- **Quick answers** (`quickAnswers`, Ctrl+Alt+Q by default): searching your Reference sections while you present. It matches the start of words you wrote, and uses no AI.
- **Review flag** (`ReviewFlag`): a note from importing a file about something to check.
- **Source file** (`SourceKind`): the PDF, Word, PowerPoint, text or Markdown file a script was made from. Undercue keeps an exact copy, and **Rebuild script from file** starts again from it.
- **Previous versions** (`versions.rs`): up to ten earlier copies of a script, kept while you edit. Restoring one brings back its sections and notes, not its name or source file.
- **Session** (`Session`): your saved place in one script, kept with the settings. It is not a login.
- **`cue` in code names** (`cue-safety`, `CueEvent`, `CUE_*`): left over from the app's old name. These are not action cues.

## Windows and views

- **Main window** (`main`): the library, editor and Settings. Closing it quits Undercue.
- **Teleprompter** (`prompter`): the floating window you read from, always on top.
- **Meeting Mode** (`meeting`): a compact teleprompter layout placed at the top of the screen, where a webcam usually is, with its own remembered position.
- **Compact and expanded** (`expanded`): the two sizes of the normal teleprompter, each with its own remembered size.
- **Mode** (`DisplayMode`): which fields the expanded teleprompter shows: Focus, Presenter or Full.
- **Script view** (`Density`): how much of the speaking script shows: full script, smart prompts or keywords.
- **Smart prompts and keywords**: shorter views made by fixed rules from your own words, not by AI.
- **Reading line** (`readingLine`): the height in the Meeting Mode text where voice following keeps the line being read.

## Safety

- **Panic hide** (`toggleVisible`, Ctrl+Alt+H by default): blanks the script and hides the teleprompter. The same keys bring it back.
- **Click-through** (`clickThrough`, Ctrl+Alt+T by default): mouse clicks pass through the teleprompter to the window behind.
- **Safety hotkeys**: panic hide and click-through. Once the main window has loaded, native code owns them, so they work even if a page is busy.
- **Page hotkeys**: the teleprompter's other hotkeys, such as next section. Native code registers them only while it is open.
- **Capture protection** (`captureExclusion`): asking Windows to leave the teleprompter, and only the teleprompter, out of screen captures. In one real call on Discord, other people couldn't see it. Teams, Zoom, Google Meet and Webex are **not yet tested**, and it is never guaranteed.
- **Protected** (`excluded`): Windows accepted that request. It doesn't prove that other people can't see the window.
- **Borrowing the keyboard** (`borrow_keyboard`): the quick answers hotkey moves typing to the teleprompter until you choose a line or press Esc. Then it goes back to the app you were using.

## Voice and AI

- **Voice following**: listens through the microphone, on this computer, and keeps your place within a section. It never changes section.
- **Off script**: voice following no longer matches what you say, so it holds your place until you return.
- **Pause on silence** (`pauseOnSilence`): pauses auto-scroll when you stop talking. It uses volume only, not words. If the microphone goes away, auto-scroll stays paused until you press Resume or the microphone opens again.
- **AI mode** (`AiMode`): off (the default), local model or copy prompt.
- **Local model** (`local`): an AI model run by another program on this computer, such as Ollama. Models that Undercue recognises as cloud models are refused.
- **Copy prompt** (`copy`): AI help without a connection. You carry the prompt to an AI tool, and its reply back, yourself.
- **Fact check**: rules, not AI, that look for names, numbers and terms in an AI suggestion that aren't in your notes. It can miss some.

## Building

- **Speech model**: the Vosk English files that voice following needs, downloaded when Undercue is built, never while it runs. A build without them works, but has no voice following.
- **Capabilities** (`src-tauri/capabilities/`): the list of what each window is allowed to ask native code to do.
