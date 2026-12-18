// Copies the offline assets that pdf.js, tesseract.js and Vosk need into
// public/vendor so they are bundled into the app (nothing is fetched at runtime).
//
// Voice following also needs an English speech model. It is downloaded here,
// at BUILD time only, from the official Vosk site, then checked against the
// SHA-256 recorded in scripts/vosk-model.sha256. To build without internet,
// set CUE_VOSK_MODEL_FILE to a local copy of the model .zip (checked against the
// same pin) or a .tar.gz (set CUE_VOSK_MODEL_SHA256 to its checksum). If no
// model is available the build continues and voice following is disabled,
// unless CUE_REQUIRE_VOICE=1 (release builds), which stops the build instead.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkArchive, readPin, stampText, stampValid, tarCommand } from './model-pin.mjs';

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
// Checksum rules live in scripts/model-pin.mjs (unit tested). In short: every
// archive, downloaded or local, must match the expected SHA-256, and a model
// left over from an earlier build is reused only if its stamp still matches.
const MODEL_NAME = 'vosk-model-small-en-us-0.15';
const MODEL_URL = `https://alphacephei.com/vosk/models/${MODEL_NAME}.zip`;
const pinFile = path.join(root, 'scripts', 'vosk-model.sha256');
const target = out('vosk', 'model.tar.gz');
const stampFile = `${target}.sha256`;
const requireVoice = process.env.CUE_REQUIRE_VOICE === '1';
const override = (process.env.CUE_VOSK_MODEL_SHA256 ?? '').trim().toLowerCase();
const pinned = fs.existsSync(pinFile) ? readPin(fs.readFileSync(pinFile, 'utf8')) : '';
const TAR = tarCommand(process.platform, process.env);

async function prepareModel() {
  const expectedSource = override || pinned;
  if (fs.existsSync(target)) {
    const stamp = fs.existsSync(stampFile) ? fs.readFileSync(stampFile, 'utf8') : '';
    if (stampValid(stamp, { expectedSource, bundledHash: sha256(target) })) return 'already present (checksum verified)';
    console.log('Speech model: the bundled copy cannot be verified against the expected checksum, so it is prepared again.');
    fs.rmSync(target, { force: true });
    fs.rmSync(stampFile, { force: true });
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cue-vosk-'));
  try {
    const local = process.env.CUE_VOSK_MODEL_FILE;
    let archive = local;
    if (!archive) {
      archive = path.join(tmp, `${MODEL_NAME}.zip`);
      console.log(`Downloading speech model (build time only): ${MODEL_URL}`);
      const res = await fetch(MODEL_URL);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      fs.writeFileSync(archive, Buffer.from(await res.arrayBuffer()));
    }
    const hash = sha256(archive);
    const verdict = checkArchive({ hash, pinned, override, downloaded: !local, requireVoice });
    if (!verdict.ok) throw new Error(verdict.error);
    if (verdict.record) {
      fs.writeFileSync(pinFile, `${hash}  ${MODEL_NAME}.zip\n`);
      console.warn(`Recorded the model checksum in scripts/vosk-model.sha256 (first download, not yet independently verified):\n  ${hash}\nCheck it against an independent source, then commit this file.`);
    }
    if (verdict.unverified) console.warn(`Speech model ${path.basename(archive)} has no expected checksum to compare with (set CUE_VOSK_MODEL_SHA256 or commit scripts/vosk-model.sha256).`);

    if (archive.endsWith('.tar.gz') || archive.endsWith('.tgz')) {
      fs.copyFileSync(archive, target);
    } else {
      // Repack the .zip as .tar.gz with one top-level folder (the format the Vosk worker reads).
      const x = path.join(tmp, 'x');
      fs.mkdirSync(x);
      if (process.platform === 'win32') execFileSync(TAR, ['-xf', archive, '-C', x]); // Windows' bsdtar reads zip
      else execFileSync('unzip', ['-q', archive, '-d', x]);
      const entries = fs.readdirSync(x);
      let folder = entries.length === 1 && fs.statSync(path.join(x, entries[0])).isDirectory() ? entries[0] : null;
      if (!folder) { folder = 'model'; fs.mkdirSync(path.join(tmp, 'wrap', folder), { recursive: true }); for (const e of entries) fs.renameSync(path.join(x, e), path.join(tmp, 'wrap', folder, e)); }
      const base = folder === 'model' && !entries.includes('model') ? path.join(tmp, 'wrap') : x;
      execFileSync(TAR, ['-czf', target, '-C', base, folder]);
    }
    fs.writeFileSync(stampFile, stampText(hash, sha256(target)));
    return `prepared from ${path.basename(archive)} (sha256 ${hash.slice(0, 12)}…)`;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

try {
  console.log(`Speech model: ${await prepareModel()}`);
} catch (e) {
  if (/mismatch|refusing/i.test(String(e))) { console.error(String(e)); process.exit(1); }
  if (requireVoice) { console.error(`Speech model not available (${e.message}) and CUE_REQUIRE_VOICE=1, so the build stops.`); process.exit(1); }
  console.warn(`Speech model not available (${e.message}). The app will build, but voice following will be disabled.`);
}
console.log('Offline assets copied to public/vendor');
