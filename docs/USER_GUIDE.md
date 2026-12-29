# User guide

## 1. Add a script

1. Open **Undercue**.
2. Click **New blank** to type your own script, or **Import file** (or drag a file into the window) to start from a PDF, Word (`.docx`), PowerPoint (`.pptx`), text (`.txt`) or Markdown (`.md`) file.
3. Undercue reads the file on your computer, finds the sections and builds the script. Scanned PDFs are read with offline OCR, which is slower and less accurate.
4. The editor opens. Check anything marked with an amber **review** note.

Each script keeps its own sections. The original file is stored separately and is never modified.

**Name:** Undercue uses the document's title. If there isn't one, or it is generic (e.g. "Demo plan"), it uses the subtitle or the file name. Click the name at the top of the editor to change it.

## 2. What the importer produces

### From a PDF

| Part of your PDF | Where it goes |
|---|---|
| Large or bold headings (e.g. "Part 1. …", "Opening") | One section each, in the original order |
| "(about 2 minutes)" in a heading | Planned time, shown in the teleprompter |
| Text after the duration (e.g. "Press Reset conversation first") | Important reminder at the top of the section |
| "Say:" text and quoted speech | Speaking script (quotation marks removed) |
| "Do / You should see / Say / How it works" tables | Each row becomes an action cue (▸) in the script, followed by the words to say. The action plus "You should see" goes to Actions, and "How it works" goes to Key points |
| "Tech to mention:", "Guardrail to name:" … | Key points, with any quoted wording moved into the script |
| "Watch out for", "Remember", "Make sure" … | Important reminders |
| Sentences starting with Click, Open, Type, Navigate… | Actions |
| "Next, let's…" / "Moving on…" | Transition |
| Cheat sheets, tough questions, checklists, "At a glance", troubleshooting | **Reference** sections. They are kept out of the run-through. Search and open them while presenting with the teleprompter's 📖 button (*Quick answers* below) |
| Images, figures, tables | A note to check the page, plus "Refer to Figure N" reminders |
| TBC / TBD / TODO | A review flag |

If no headings are found, Undercue creates one section per page and tells you.

### From a Word document

Your words go into the speaking script in the order you wrote them, unless the document has "Say:" lines (see below).

| Part of your document | Where it goes |
|---|---|
| The **Title** style, or a single top heading at the start | The name of the script |
| Headings (Heading 1, 2 …) | The highest level makes the sections. Smaller headings become a **▸ Cue** in the script |
| Short bold lines, if there are no headings | One section each, with a note |
| A page break or two empty lines, if there are neither | Starts a new section |
| Bold, italic, lists and tick boxes | Kept, with the numbers Word shows |
| Automatic numbers on headings | Kept if they have a word in them, such as "Part 1:". Plain ones, such as "1.", are left out |
| Tables | Key points, with a note to check them. If the first row is marked as a heading row or is the only bold one, its headings are shown with each cell. A long heading, or one with nothing under it, is shown once. "Do / Say" tables work as in a PDF |
| Images and charts | Left out, with a note |

- Also left out, with a note: the subtitle, a table of contents, hidden text, footnotes, comments, equations, embedded documents, decorative text (old WordArt), and symbols Undercue doesn't know. Headers and footers are left out without a note. Links keep their words but not their address.
- **Tracked changes:** suggested additions are kept and suggested deletions are not. A note reminds you to check.
- Undercue can't open a document with a password, or the older `.doc` format. Save it as `.docx` without a password first. Files can be up to 50 MB.

### From a PowerPoint presentation

Each slide becomes a section, in the order the slides are shown.

| Part of your slide | Where it goes |
|---|---|
| Speaker notes | The speaking script, as you wrote them. "Say:" and "Do:" lines are not sorted |
| Title | The section's name, or "Slide 3" if it has none. "(2 minutes)" at the end sets the planned time |
| Other text and tables | Key points, in the order PowerPoint stores them, which can differ from how the slide looks |
| A hidden slide | Its own section, marked as optional, with a note |
| Images, charts and diagrams, including the words in them | Left out, with a note |

- A note tells you which slides have no speaker notes.
- Also left out, with a note: equations and hidden shapes. Footers, dates and slide numbers are left out without a note. So are comments, animations and the words in videos.
- Undercue can't open a presentation with a password, or the older `.ppt` format. Save it as `.pptx` without a password first. Files can be up to 200 MB.
- Google Slides: choose **File → Download → Microsoft PowerPoint (.pptx)**.

### From a text or Markdown file

Your words go into the speaking script in the order you wrote them.

| Part of your file | Where it goes |
|---|---|
| A single `#` heading at the top | The name of the script |
| The next level of heading (e.g. `##`) | One section each. "(about 2 minutes)" sets the planned time, as in a PDF |
| Smaller headings | A **▸ Cue** in the script |
| `---` on a line of its own, if there are no headings | Starts a new section. In a `.txt` file, a gap of two or more empty lines does too |
| Tables | Key points, each cell with its column's heading, and a note to check them. "Do / Say" tables work as in a PDF |
| TBC / TBD / TODO | A review flag |

- **Files with "Say:" lines** (or a "Say" column in a table) are treated as a plan: they are sorted into script, actions, key points and reminders, as in the PDF table above. "Script:" lines work too if there is more than one, all the words after it are in quotation marks, or there is also a "Do:" or "Action:" line. So do "Narration:", "Wording:" and "Talk track:" when they are bold. A single "Script: Jane Smith" is left as it is.
- **Markdown:** bold, italic, lists and tick boxes are kept. A link keeps its words but not its address. Images are left out, with a note, and so are settings lines at the top of the file. HTML is shown as plain text, except comments (`<!-- -->`), which are left out.
- **Text files** are taken as they are, apart from `#` headings, underlined headings and lists. A line that looks wrapped (50 to 100 characters, not ending a sentence) is joined to the next one.
- Files can be up to 2 MB.

## 3. Edit the script

- **Sections sidebar.** Drag to reorder, or use the ↑ ↓ buttons. **+** adds a section after the selected one.
- **Section type.** *Opening*, *Main* and *Closing* sections form the run-through. *Reference* sections are opened on demand.
- **Merge** joins the selected section with the next one and keeps all the words of both. The first section's transition moves into the script, just before the second section's title. If neither section has a script, both go into the key points. If the second one is a Reference section, the transition stays at the end. **Split** cuts the speaking script at the cursor and moves the rest into a new section.
- **Formatting.** Bold, italic, highlight (important phrases), heading, **▸ Cue** (an on-screen step inside the script), bullet and numbered lists, undo/redo. Copy and paste work as usual.
- Changes save automatically ("Saved" appears next to the name).
- **Preview** shows every section as it will appear in Full Notes mode.
- **Source file menu.** **Replace file** stores a new source without changing your script. **Rebuild script from file** re-runs the conversion, and can keep a copy of your edited version first.
- **Previous versions** (the clock button next to *Saved*): choose an earlier version, read it, and select **Restore this version**.
  - Undercue keeps one when you start changing a script, then about every ten minutes while you edit. It also keeps one before you rebuild the script, delete a section or restore a version, so you can go back again. If it can't keep that copy, it changes nothing and tells you; for a section, it asks whether to delete it anyway.
  - It keeps up to ten for each script. After that it thins them out: recent ones stay close together, older ones further apart, and the first one always stays.
  - Restoring brings back the sections and their notes. The script's name and its source file stay as they are.
  - The versions are on this computer, in the same folder as the script, so they don't protect you if the computer is lost. Words you delete can stay in them until you delete the whole script, and **Duplicate** doesn't copy them.

### AI assistant (optional)

Turn it on in **Settings → AI assistant**, using either a local model (Ollama) or copy-prompt mode. Then click **✦** above a section:
- **Make speakable** writes the speaking script from the section's notes.
- **Suggest a transition** links the section to the next one.

You see exactly what will be sent. Every suggested paragraph shows where it came from, and anything not in your notes is marked in red. Edit or untick paragraphs, then choose **Replace script**, **Add to end** or **Discard**. **Undo** is offered afterwards. See [AI_ASSISTANT.md](AI_ASSISTANT.md).

## 4. Present

Click **Start teleprompter** (or **Present** on the library card).

**Expanded mode** shows:
- the progress tracker (click any segment to jump), the section number and title (click for a jump list and *Restart from the beginning*), the planned minutes, and whether you are ahead or behind (see *Timing* below);
- **Focus / Presenter / Full** modes:
  - *Focus*: only the speaking script.
  - *Presenter*: the script, plus Don't-forget reminders and Do actions.
  - *Full*: everything, plus Key points, the next section's talking points and the transition.
- the footer: **Prev**, **Back** (return to where you were before a jump), **✓ Mark complete**, **auto-scroll** (pauses for 2.5 s whenever you scroll by hand), and **Next: <section>**.
- the header: timer (click to pause; shows planned total), privacy badge, display settings (text size, line spacing, background opacity, scroll speed), lock position, collapse, hide and close.

**Compact mode** shows the section title, main speaking prompt, progress, Previous/Next, expand and hide.

**Timing.**
- **Before you present,** the editor shows about how long each section and the whole run-through take to say. The estimate comes from the number of words and your **speaking pace** in Settings (140 words a minute to begin with). Action cues aren't counted, and time for clicking, questions or pauses isn't added.
- **Your own pace:** once voice following has followed you for a minute, it replaces that number with your measured pace, if the two are clearly different. If you change the number while presenting, Undercue measures for another minute first. Only the number is saved, on this computer. An open teleprompter keeps the pace it started with, so its plan doesn't shift while you talk.
- **While you present,** a script with planned minutes on at least one section shows **On time**, **2 min ahead** or **1 min behind**. A section without planned minutes counts as its estimated time. Undercue compares the timer with the section you are in, not your exact line, and says nothing about differences under half a minute.
- **Starting part-way:** if the teleprompter opens at your saved place, the plan runs from that section. If you go to an earlier section in the first minute, or stay in one for more than a minute, the plan starts from there instead. A shorter look back keeps your start, and shows no comparison until you return to it. **Restart from the beginning** starts everything again, so use it when you begin if you opened the teleprompter early.
- **When time is short,** the planned time changes colour for the last fifth of the section or talk (at least 15 seconds, at most 2 minutes), then turns red when it has run out. There is no sound.
- Pausing the timer pauses all of this. Turning off the timer hides ahead or behind. Compact mode doesn't show timing.

**Pause and resume.** One control pauses whichever is moving the text:
- **Ctrl + Alt + P** (or Space when the teleprompter has focus) pauses and resumes. With auto-scroll on, it holds the text still. With voice following on, Undercue keeps listening but stops following, which is useful while you answer a question. Anything said while paused is ignored when you resume, so it can't make the text jump.
- **Pause while the pointer is over the text** (on by default): auto-scroll holds still while your mouse is over the script, so you can read or scroll by hand.
- **Pause when I stop talking** (off by default, Display panel): auto-scroll moves only while you are speaking and waits when you stop. It uses microphone volume only (no speech recognition) and adapts to background noise such as fans. If the microphone is unplugged, the script pauses and says so. **Resume** carries on without it, and the microphone button beside it tries the microphone again.
- Scrolling by hand always wins. Auto-scroll eases in and out instead of jerking, and a strip above the footer always says why it's paused, with quick − / + speed buttons.

**Quick answers.** When someone asks a question, find your prepared reply in the script's Reference sections:
1. Press **Ctrl + Alt + Q** and type the start of a word or two from the question. With nothing typed, all your Reference sections are listed.
2. Choose a line with ↑ ↓ and **Enter**, or click it. That section opens at the line you chose. **Esc** closes the search.
3. Press **Ctrl + Alt + Q** again, or click **Back to…**, to return to the same place in your script.

- **Your keyboard:** while the search is open after the hotkey, what you type goes to Undercue, so Space won't unmute you in Teams. When you choose a line or press Esc, the keyboard goes back to the app you were using. If Windows doesn't allow the switch, the search says so: click the box to type, and click your meeting app afterwards.
- **With the mouse:** the 📖 button opens the same search. As with any click on the teleprompter, click your meeting app before typing there again.
- Auto-scroll and voice following wait while an answer is open. It works in Meeting Mode, compact and expanded, but does nothing while the teleprompter is hidden.
- The search matches your own words. It doesn't use AI and won't find words that mean the same thing.

**Voice following (optional).** Click the microphone button to have Undercue follow your place as you speak. Said words fade, the next words are highlighted and the line stays in view. At the end of a section the Next button glows. If the microphone is unplugged, Undercue keeps your place and tells you; click the button again to carry on. See [VOICE.md](VOICE.md).

Undercue never moves to another section by itself. Pressing **Next** marks the current section complete. Your place is remembered if you close the teleprompter or the app.

The window can be dragged by its header and resized from the bottom-right corner, and it remembers its position and size separately for compact and expanded mode. If a saved position is on a monitor that is no longer connected, or the monitor is unplugged while you present, the window moves back to a connected screen.

### Default keyboard shortcuts

These work even while Teams or your browser has focus. Change them in **Settings**.

| Action | Shortcut |
|---|---|
| Next section | Ctrl + Alt + PgDn |
| Previous section | Ctrl + Alt + PgUp |
| **Panic** hide / show teleprompter | Ctrl + Alt + H |
| Full script / smart prompts / keywords | Ctrl + Alt + M |
| Quick answers: search / back to script | Ctrl + Alt + Q |
| Click-through on / off | Ctrl + Alt + T |
| Expand / collapse (not in Meeting Mode, which has one size) | Ctrl + Alt + X |
| Text size + / − | Ctrl + Alt + = / Ctrl + Alt + − |
| Scroll up / down | Ctrl + Alt + K / Ctrl + Alt + J |
| Voice following on / off | Ctrl + Alt + V |
| Pause / resume (auto-scroll or voice following) | Ctrl + Alt + P (or Space when the teleprompter has focus) |

Panic hide/show and click-through are registered by Undercue's native code as soon as the main window opens, and stay active while Undercue is running, even if global hotkeys are turned off, so you can always hide the script or get the mouse back. If another app has taken one of them, the bar at the top of the main window has the same buttons, and so does the Undercue icon in the system tray (click it for **Hide or show the teleprompter**, **Turn off click-through**, **Open Undercue** and **Quit Undercue**).

The tray icon starts in the hidden icons (the **^** arrow next to the clock), because that is where Windows 11 puts new icons. To keep it in view, drag it out next to the clock, or turn Undercue on in **Settings → Personalization → Taskbar → Other system tray icons**. From the keyboard: press **Win + B**, then **Enter** to open the hidden icons, use the arrow keys to reach Undercue if it isn't already selected, and press **Enter** for its menu. Choose an item with the arrow keys and Enter.

For online meetings, use **Meeting mode** (see [MEETING_MODE.md](MEETING_MODE.md)).

These defaults avoid Teams' Ctrl+Shift shortcuts and Windows' Win-key shortcuts. They also avoid Ctrl+Alt+vowels, which type á é í ó ú on UK and Irish keyboards, and Ctrl+Alt+arrows, which rotate the screen on some Intel graphics drivers. On a German keyboard, Ctrl+Alt+Q is also how you type @, so choose another shortcut for quick answers in Settings. When the teleprompter itself has focus, ← → ↑ ↓, PgUp/PgDn and + / − also work.

**What does this button do?** Rest the mouse on an icon button for a moment, or move to it with **Tab**, to see its name, what it does and its shortcut if it has one. A hint goes away by itself after 10 seconds. Hints don't appear while click-through is on, because the mouse goes to the app behind.

## 5. Library

On a script card: **Present**, **Edit script**, and **⋯** for Rename, Duplicate (copies the script and the stored file) and Delete (asks first).

## 6. Before you present

1. Open the script and read every amber review flag.
2. Do the screen-sharing test in [SCREEN_SHARING.md](SCREEN_SHARING.md).
3. If you use voice following, rehearse a full run with it switched on, with Teams open and using the same microphone.
4. Rehearse once with the teleprompter, Next/Prev hotkeys and the window where you want it, then **lock** it.
