# Undercue

Read [docs/golden-rules.md](docs/golden-rules.md) before starting any task. The rules override speed and convenience. If a task would break one, stop and ask the owner.

- What is planned: [docs/PLAN.md](docs/PLAN.md)
- What has and hasn't been tested: [docs/TESTING.md](docs/TESTING.md)
- Checks: `npm test`, `npm run typecheck`, `cargo test --locked` and `cargo clippy --locked --all-targets -- -D warnings` (the last two in `src-tauri`)
