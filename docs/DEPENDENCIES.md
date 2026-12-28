# Dependency inventory

Every direct dependency is listed below. Exact versions, including transitive ones, are pinned with integrity hashes in `package-lock.json` (npm) and `src-tauri/Cargo.lock` (Rust).

**None of these components makes internet connections in Undercue.** The only network code is the optional AI assistant's connection to a model on your own computer (`src-tauri/src/ai.rs`, loopback only, no TLS). The Content-Security-Policy blocks external hosts, and every asset (PDF fonts, OCR engine, OCR language data, speech model) is bundled.

## Shipped in the app — JavaScript (runs inside WebView2)

| Package | Version | Licence | Purpose | Source | Permissions / external communication |
|---|---|---|---|---|---|
| react, react-dom | 19.3.1 | MIT | User interface | github.com/facebook/react | None |
| @tauri-apps/api | 2.13.0 | MIT / Apache-2.0 | Calls Undercue's own Rust commands; window control; events between Undercue's two windows | github.com/tauri-apps/tauri | Only what the capability files allow |
| pdfjs-dist | 6.5.438 | Apache-2.0 | Reads PDF text, fonts and page images | github.com/mozilla/pdf.js | None (eval disabled; fonts/cmaps bundled) |
| fflate | 0.8.4 | MIT | Unpacks the text inside Word and PowerPoint files, which are zip files (loaded only when needed) | github.com/101arrowz/fflate | None. No install scripts and no packages of its own |
| tesseract.js, tesseract.js-core | 7.0.0 | Apache-2.0 | Offline OCR for scanned pages (loaded only when needed) | github.com/naptha/tesseract.js | None. Its default CDN paths are overridden with bundled files |
| @tesseract.js-data/eng | 1.0.0 (4.0.0_best_int model) | Package MIT; model data Apache-2.0 (Tesseract) | English OCR model | github.com/naptha/tessdata | None |
| @tiptap/react, @tiptap/starter-kit, @tiptap/extension-highlight, @tiptap/pm | 3.35.1 | MIT | Rich-text script editor (built on ProseMirror) | github.com/ueberdosis/tiptap | None (link extension disabled) |
| vosk-browser | 0.0.8 | Apache-2.0 | Offline speech recognition engine (Vosk/Kaldi in WebAssembly) for voice following. Only its worker is used, written out as a file at build time | github.com/ccoreilly/vosk-browser | Microphone audio passed to it in memory; loads the model from the app's own files; no network |
| Vosk model `vosk-model-small-en-us-0.15` | 0.15 | Apache-2.0 | English speech model (about 40 MB), bundled at build time | alphacephei.com/vosk/models | None at runtime (downloaded at build time only, SHA-256 pinned) |

## Shipped in the app — Rust (native)

| Crate | Version | Licence | Purpose | External communication |
|---|---|---|---|---|
| tauri | 2.x (lock: 2.13.0), feature `tray-icon` | MIT / Apache-2.0 | Desktop shell, WebView2 window, IPC. The `tray-icon` feature adds the system-tray icon and menu (`tray-icon` 0.27, MIT / Apache-2.0, already in the lock file through Tauri, so no new crates were added). Tests also use its `test` feature, which is not in the shipped app | None used by Undercue |
| tauri-plugin-global-shortcut | 2.x | MIT / Apache-2.0 | Hotkey registration (uses `global-hotkey` → Win32 `RegisterHotKey`) | None |
| tauri-plugin-single-instance (desktop only) | 2.x (lock: 2.5.5) | MIT / Apache-2.0 | Only one copy of Undercue runs: opening it again brings the running copy forward. On Windows it uses a named mutex and a small invisible window that receives a `WM_COPYDATA` message from the second launch. No JavaScript API, no capability needed | None. It switches on tokio's `net` feature, which adds `mio` (MIT) and `socket2` (MIT / Apache-2.0) to the build, but it opens no sockets on Windows. On Linux it uses the D-Bus session bus |
| serde, serde_json | 1.x | MIT / Apache-2.0 | JSON reading/writing | None |
| ureq | 3.x (no default features: **no TLS**, JSON only) | MIT / Apache-2.0 | HTTP client for the optional AI assistant's local model connection | Plain HTTP to `127.0.0.1` only, enforced in `src/ai.rs`; cannot make HTTPS connections |
| raw-window-handle | 0.6 | MIT / Apache-2.0 / Zlib | Gets the window handle for capture exclusion | None |
| windows-sys (Windows only) | 0.61 | MIT / Apache-2.0 | `SetWindowDisplayAffinity` / `GetWindowDisplayAffinity`, plus window-handle checks (`IsWindow`, `GetAncestor`, `GetWindowThreadProcessId`, `GetCurrentProcessId`, `GetLastError`), the foreground window (`GetForegroundWindow`, `SetForegroundWindow`) and always-on-top (`GetWindowLongPtrW`, `SetWindowPos`). Features: `Win32_Foundation`, `Win32_UI_WindowsAndMessaging`, `Win32_System_Threading` | None |

Tauri pulls in about 330 transitive crates (e.g. `tao`, `wry`, `webview2-com`, `windows`). List them with `cargo tree --manifest-path src-tauri/Cargo.toml`, and check them for known vulnerabilities with `cargo install cargo-audit && cargo audit`.

## Build and test only (not shipped)

| Package | Purpose |
|---|---|
| @tauri-apps/cli | Builds the app and installers |
| vite, @vitejs/plugin-react, typescript, @types/react, @types/react-dom | Compile and bundle the UI |
| vitest | Unit tests |
| tauri-build (Rust) | Build script |
| Python: reportlab, pillow (`scripts/make-fixtures.py`); python-docx (MIT, `scripts/make-docx-fixtures.py`); python-pptx (MIT, `scripts/make-pptx-fixtures.py`); selenium + tauri-driver (`tests/e2e`) | Optional test tooling |

## System component (not bundled)

| Component | Notes |
|---|---|
| Microsoft Edge WebView2 Runtime | Part of Windows 10/11 and maintained by Windows Update. Undercue's installer does not download it. |

## Checking for vulnerabilities

```powershell
npm audit --omit=dev
cargo audit --file src-tauri/Cargo.lock
```

`npm audit --omit=dev` reports 2 moderate findings, both from the old `uuid` declared by vosk-browser. Undercue is not affected (see [SECURITY.md](SECURITY.md), Known limitations). There are no other findings.
