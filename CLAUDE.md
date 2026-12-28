# Undercue

Read [docs/golden-rules.md](docs/golden-rules.md) before starting any task. The rules override speed and convenience. If a task would break one, stop and ask the owner.

- Before changing how parts connect, or anything about files, permissions or the network: [docs/architecture.md](docs/architecture.md)
- When a word in the code or a request could be ambiguous, such as script, demo, section, cue, mode or view: [GLOSSARY.md](GLOSSARY.md)
- What is planned: [docs/PLAN.md](docs/PLAN.md)
- What has and hasn't been tested: [docs/TESTING.md](docs/TESTING.md)
- Checks: `npm test`, `npm run typecheck`, `cargo test --locked` and `cargo clippy --locked --all-targets -- -D warnings` (the last two in `src-tauri`)
