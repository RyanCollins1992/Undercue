# Build, install, verify and uninstall

> **Company laptop:** installing build tools (Visual Studio Build Tools, Rust) or an unsigned app may need IT approval. Do not try to get around application allowlisting, SmartScreen or endpoint protection. Ask IT, or build on a machine you are allowed to use (for example with the GitHub Actions workflow below) and give IT the installer, its checksum and this repository to review.

## Option A — build with GitHub Actions (no tools on your laptop)

1. Fork the repository on GitHub (or push this folder to a repository of your own).
2. Go to **Actions → Build Windows → Run workflow** (`.github/workflows/build-windows.yml`). It runs only when started manually.
3. Download the `undercue-windows` artifact. It contains:
   - `Undercue_1.0.0_x64-setup.exe`: per-user installer, **no administrator rights needed**
   - `Undercue_1.0.0_x64_en-US.msi`: per-machine installer for IT deployment (needs admin)
   - `SHA256SUMS.txt`
4. Verify the checksum (see below), then install.

## Option B — build on Windows

Prerequisites (one-off):

| Tool | Version | Notes |
|---|---|---|
| Node.js | 22 LTS or later (tested with 24) | <https://nodejs.org> |
| Rust | stable, MSVC toolchain | <https://rustup.rs> |
| Visual Studio Build Tools | 2022 or later (tested with 2026), "Desktop development with C++" | Required by Rust on Windows (admin to install) |
| WebView2 Runtime | Evergreen | Pre-installed on Windows 10/11 |

```powershell
npm ci                      # installs the exact versions in package-lock.json
npm test                    # unit tests (importing files, validation)
cargo test --locked --manifest-path src-tauri/Cargo.toml
npx tauri build             # → src-tauri\target\release\bundle\nsis\*.exe and \msi\*.msi
```

For development with hot reload: `npx tauri dev`.

`npm ci`, `cargo` and the first `npm run build` (which downloads the 40 MB speech model, see [VOICE.md](VOICE.md)) need internet access **at build time only**. The built app never uses the internet (the optional AI assistant only talks to a model on your own computer). To build without the model, just let the download fail: voice following will be disabled and everything else works. Release builds (the GitHub Actions workflow) set `CUE_REQUIRE_VOICE=1` and stop instead, so an installer never ships without voice following by accident.

## Install

Run `Undercue_1.0.0_x64-setup.exe`. It installs for the current user only (`installMode: currentUser`). It:
- needs no administrator rights,
- adds no services, scheduled tasks or start-up entries,
- does not download WebView2. `webviewInstallMode` is `skip`, so the installer makes no network connection. WebView2 is already part of Windows 10/11; if a machine lacks it, IT must install it.

The installer is **not code-signed**, so Windows SmartScreen may warn about an unknown publisher. Signing needs a code-signing certificate, which your company would normally provide. Do not disable SmartScreen to install it. Ask IT if the warning blocks installation.

## Verify build integrity

1. **Checksums.** Compare the installer hash with `SHA256SUMS.txt` from the same build:
   ```powershell
   Get-FileHash .\Undercue_1.0.0_x64-setup.exe -Algorithm SHA256
   ```
2. **Pinned dependencies.** `package-lock.json` and `src-tauri/Cargo.lock` pin every dependency version and its integrity hash. `npm ci` and `cargo --locked` refuse to build if anything differs. The speech model, downloaded or supplied with `CUE_VOSK_MODEL_FILE`, is checked against `scripts/vosk-model.sha256`, which is committed in the repository. A model left over from an earlier build is reused only if its checksum stamp still matches.
3. **Source review.** All application logic is in `src/` (TypeScript) and `src-tauri/src/` (about 900 lines of Rust). There is no obfuscated or minified first-party code in the repository.
4. **Network check (optional).** While Undercue is running with the AI assistant off, this should list no connections. It includes the built-in browser (WebView2) processes that Undercue starts:
   ```powershell
   $ids = @((Get-Process undercue).Id) + (Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | Where-Object CommandLine -like '*undercue*').ProcessId
   Get-NetTCPConnection -OwningProcess $ids -ErrorAction SilentlyContinue
   ```
   See [SECURITY.md](SECURITY.md).

Builds are not bit-for-bit reproducible across machines (compiler paths and timestamps differ), so verify checksums against the build you or IT produced.

## Uninstall

1. **Settings → Apps → Installed apps → Undercue → Uninstall** (or *Add or remove programs*).
2. The uninstaller offers to delete application data. To remove it manually, delete:
   - `%LOCALAPPDATA%\io.github.ryancollins1992.undercue\` (your demonstrations, stored original files, preferences, and WebView2 cache)
   - `%LOCALAPPDATA%\Undercue\` (the program, if anything is left)

Nothing else is written to the system: no registry entries beyond the standard uninstall entry, no services and no start-up items.
