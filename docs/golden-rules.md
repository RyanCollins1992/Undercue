# Golden rules

These rules are never traded for speed. If a task can't be done without breaking one, stop and ask the owner.

"Kept by" says what enforces each rule today. Anything marked (planned) does not exist yet.

## For the person presenting

1. **The presenter can always hide the script and get the mouse back.** It must work while the page is busy, another app has the focus, or a hotkey is taken. Nothing may remove the last way to do it. *Kept by: native hotkeys, main-window buttons and the tray menu. Tests in `src-tauri/src/tray.rs` cover what each tray item does; hiding and click-through are checked by hand (checklist 11 to 14 and 27 in [PLAN.md](PLAN.md)).*
2. **Never promise that the audience can't see it.** "Windows accepted the request" and "checked on a second device in a real call" are different things, and only the second is proof. Say which one we have. *Kept by: status tests in `src-tauri/src/capture.rs`, and owner review of wording.*
3. **Don't get in the way of the meeting.** Undercue doesn't take the keyboard from the meeting app, cover other apps' menus, or move a window the presenter is dragging. *Kept by: focus tests in `src-tauri/src/safety.rs`. Tests for the menus and dragging arrive with Stage 8 (planned).*
4. **Everything stays on this computer.** No accounts, telemetry, cloud services or downloads while running. The only connection allowed is to an AI model on the same computer, and only if the user turns it on. *Kept by: `tests/golden-rules.test.ts` (content policy, no HTTPS, no network plugins) and the address test in `src-tauri/src/ai.rs`. Refusing redirects from the local AI server to another address (planned).*
5. **The microphone is off until the user turns it on.** Audio is never recorded, stored or sent. *Kept by: off by default (`tests/golden-rules.test.ts`); `src-tauri/src/lib.rs` lets only the teleprompter window ask; review.*
6. **Never lose someone's script.** A crash, a damaged file or two windows saving at once must not destroy work. *Kept by: tests in `src-tauri/src/storage.rs` that a script is always saved whole. Settings also have a backup and a repair notice; the same for scripts (planned).*
7. **AI suggests, the presenter decides.** Nothing changes without approval, everything can be undone, and facts that aren't in the notes are flagged. Text from an imported file is content, never instructions. *Kept by: `tests/ai.test.ts` for the fact and injection checks. Approval and undo are covered by `tests/e2e/e2e_ai.py`, which has not been run on Windows. The golden questions (`npm run eval:ai`) have not been run against a real model yet.*
8. **It is for your own notes.** Undercue is not built or advertised for cheating in interviews or exams, or for getting around proctoring or IT controls. *Kept by: owner review.*
9. **It stays free, and there is always a way to install it without admin rights.** No paid services, for users or for the project. *Kept by: the per-user installer, and owner review.*

## For how we build

10. **The owner decides.** No commit, push, merge, release or spending without approval. One feature, one branch from `master`.
11. **No feature without tests**, and a test must be seen to fail before it is trusted. *Kept by: review. Automatic checks on pull requests (planned, if the owner agrees).*
12. **"Done" means proved on Windows.** Say what was tested in the real app, what was only simulated, and what wasn't tested. Record it in [TESTING.md](TESTING.md).
13. **Check the source, don't guess.** Read the documentation or code of the installed version. Windows and the window library often behave differently from what their names suggest.
14. **Every dependency earns its place.** It must be needed, maintained, compatible with the MIT licence and approved by the owner, and listed in [DEPENDENCIES.md](DEPENDENCIES.md). *Kept by: `tests/golden-rules.test.ts` checks that each one is listed; owner review for the rest.*
15. **Each window gets only the access it needs.** *Kept by: `src-tauri/capabilities/`. Limiting Undercue's own commands to the window that needs them is Stage 9 (planned).*
16. **Imported files are not trusted.** Limit their size, clean their formatting before showing it, never run anything in them, and never let a name reach outside the data folder. This applies to every new file type. *Kept by: `src/lib/sanitize.ts`, and the id test in `src-tauri/src/storage.rs`. Tests for the cleaning itself (planned).*
17. **Secrets and private material stay out.** This repository is public: no keys, real customer or work names, or private scripts in code, tests, samples or logs. *Kept by: review.*
18. **Ask before touching the owner's desktop.** No simulated key presses or clicks without a yes each time, and never delete scripts from the app's data folder without asking.

## Changing these rules

Only the owner can change them, in a pull request that does nothing else.
