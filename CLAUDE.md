# Undercue

Read [docs/golden-rules.md](docs/golden-rules.md) before starting any task. The rules override speed and convenience. If a task would break one, stop and ask the owner.

Keep [GLOSSARY.md](GLOSSARY.md) and [docs/architecture.md](docs/architecture.md) up to date. If a change adds, renames, removes or alters a term, a part, a connection, a stored file or something listed as planned, update them in the same branch. `tests/docs.test.ts` catches names and files that are gone, and some new files. It can't notice a new term or connection, or an explanation that has become wrong, so read both documents too.

- Before changing how parts connect, or anything about files, permissions or the network: [docs/architecture.md](docs/architecture.md)
- When a word in the code or a request could be ambiguous, such as script, demo, section, cue, mode or view: [GLOSSARY.md](GLOSSARY.md)
- What is planned: [docs/PLAN.md](docs/PLAN.md)
- What has and hasn't been tested: [docs/TESTING.md](docs/TESTING.md)
- Checks: `npm test`, `npm run typecheck`, `cargo test --locked` and `cargo clippy --locked --all-targets -- -D warnings` (the last two in `src-tauri`)
