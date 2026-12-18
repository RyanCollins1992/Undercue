// Copies the offline assets that pdf.js, tesseract.js and Vosk need into
// public/vendor so they are bundled into the app (nothing is fetched at runtime).
//
// Voice following also needs an English speech model. It is downloaded here,
// at BUILD time only, from the official Vosk site, then checked against the
// SHA-256 recorded in scripts/vosk-model.sha256. To build without internet,
// set CUE_VOSK_MODEL_FILE to a local copy of the model .zip or .tar.gz. If no
// model is available the build continues and voice following is disabled.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const nm = (...p) => path.join(root, 'node_modules', ...p);
const out = (...p) => path.join(root, 'public', 'vendor', ...p);
const copyDir = (from, to) => { fs.mkdirSync(to, { recursive: true }); fs.cpSync(from, to, { recursive: true }); };
const copy = (from, to) => { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to); };
const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

// ---- pdf.js + OCR ----
copyDir(nm('pdfjs-dist', 'standard_fonts'), out('pdfjs', 'standard_fonts'));
copyDir(nm('pdfjs-dist', 'cmaps'), out('pdfjs', 'cmaps'));
if (fs.existsSync(nm('pdfjs-dist', 'wasm'))) copyDir(nm('pdfjs-dist', 'wasm'), out('pdfjs', 'wasm'));
copy(nm('tesseract.js', 'dist', 'worker.min.js'), out('ocr', 'worker.min.js'));
copy(nm('tesseract.js-core', 'tesseract-core-simd-lstm.wasm.js'), out('ocr', 'tesseract-core-simd-lstm.wasm.js'));
copy(nm('@tesseract.js-data', 'eng', '4.0.0_best_int', 'eng.traineddata.gz'), out('ocr', 'eng.traineddata.gz'));

// ---- Vosk worker ----
// vosk-browser ships its worker as base64 inside vosk.js and starts it from a
// blob: URL. We write it out as a normal file instead, so it is served from the
// app's own origin like every other asset.
{
  const src = fs.readFileSync(nm('vosk-browser', 'dist', 'vosk.js'), 'utf8');
  const m = src.match(/createBase64WorkerFactory\('([A-Za-z0-9+/=]+)'/);
  if (!m) throw new Error('Could not find the Vosk worker inside vosk-browser/dist/vosk.js');
  const body = Buffer.from(m[1], 'base64').toString('utf8');
  const code = body.substring(body.indexOf('\n', 10) + 1); // same as vosk-browser's own loader
  fs.mkdirSync(out('vosk'), { recursive: true });
  fs.writeFileSync(out('vosk', 'vosk-worker.js'), code);
}

// ---- Vosk English model (build time only) ----
const MODEL_NAME = 'vosk-model-small-en-us-0.15';
const MODEL_URL = `https://alphacephei.com/vosk/models/${MODEL_NAME}.zip`;
const pinFile = path.join(root, 'scripts', 'vosk-model.sha256');
const target = out('vosk', 'model.tar.gz');

async function prepareModel() {
  if (fs.existsSync(target)) return 'already present';
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cue-vosk-'));
  try {
    let archive = process.env.CUE_VOSK_MODEL_FILE;
    if (!archive) {
      archive = path.join(tmp, `${MODEL_NAME}.zip`);
      console.log(`Downloading speech model (build time only): ${MODEL_URL}`);
      const res = await fetch(MODEL_URL);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      fs.writeFileSync(archive, Buffer.from(await res.arrayBuffer()));
    }
    const hash = sha256(archive);
    const pinned = fs.existsSync(pinFile) ? fs.readFileSync(pinFile, 'utf8').trim().split(/\s+/)[0] : '';
    if (!process.env.CUE_VOSK_MODEL_FILE) {
      if (pinned && pinned !== hash) throw new Error(`Speech model checksum mismatch!\n  expected ${pinned}\n  got      ${hash}\nRefusing to bundle it.`);
      if (!pinned) {
        fs.writeFileSync(pinFile, `${hash}  ${MODEL_NAME}.zip\n`);
        console.warn(`Recorded the model checksum in scripts/vosk-model.sha256 (first download):\n  ${hash}\nCommit this file so later builds are verified against it.`);
      }
    }
    if (archive.endsWith('.tar.gz') || archive.endsWith('.tgz')) { fs.copyFileSync(archive, target); return `copied ${path.basename(archive)}`; }
    // Repack the .zip as .tar.gz with one top-level folder (the format the Vosk worker reads).
    const x = path.join(tmp, 'x');
    fs.mkdirSync(x);
    if (process.platform === 'win32') execFileSync('tar', ['-xf', archive, '-C', x]); // Windows' bsdtar reads zip
    else execFileSync('unzip', ['-q', archive, '-d', x]);
    let entries = fs.readdirSync(x);
    let folder = entries.length === 1 && fs.statSync(path.join(x, entries[0])).isDirectory() ? entries[0] : null;
    if (!folder) { folder = 'model'; fs.mkdirSync(path.join(tmp, 'wrap', folder), { recursive: true }); for (const e of entries) fs.renameSync(path.join(x, e), path.join(tmp, 'wrap', folder, e)); }
    const base = folder === 'model' && !entries.includes('model') ? path.join(tmp, 'wrap') : x;
    execFileSync('tar', ['-czf', target, '-C', base, folder]);
    return `prepared from ${path.basename(archive)} (sha256 ${hash.slice(0, 12)}…)`;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

try {
  console.log(`Speech model: ${await prepareModel()}`);
} catch (e) {
  if (/mismatch/.test(String(e))) { console.error(String(e)); process.exit(1); }
  console.warn(`Speech model not available (${e.message}). The app will build, but voice following will be disabled.`);
}
console.log('Offline assets copied to public/vendor');
