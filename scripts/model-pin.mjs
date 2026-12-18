// Checksum rules for the bundled speech model. Pure functions, so the rules
// can be unit tested (tests/model-pin.test.ts) without downloading anything.
//
// The rules:
//   * Any archive is bundled only if its SHA-256 matches the expected value:
//     CUE_VOSK_MODEL_SHA256 if set, otherwise scripts/vosk-model.sha256.
//     This applies to downloads AND to local files (CUE_VOSK_MODEL_FILE).
//   * With no expected value, a fresh download may be trusted once and its
//     checksum recorded (trust on first use), unless CUE_REQUIRE_VOICE=1.
//   * An already-bundled model is reused only if its stamp file says it was
//     made from the expected archive and the bundled file is unchanged.
import path from 'node:path';

const HEX64 = /^[0-9a-f]{64}$/;

/** First field of a `sha256sum`-style line, or '' if it is not a SHA-256. */
export function readPin(text) {
  const first = String(text ?? '').trim().split(/\s+/)[0]?.toLowerCase() ?? '';
  return HEX64.test(first) ? first : '';
}

/**
 * Decide whether an archive may be bundled.
 * @returns {{ ok: true, record?: boolean, unverified?: boolean } | { ok: false, error: string }}
 */
export function checkArchive({ hash, pinned = '', override = '', downloaded, requireVoice = false }) {
  const expected = override || pinned;
  if (expected) {
    return expected === hash
      ? { ok: true }
      : { ok: false, error: `Speech model checksum mismatch!\n  expected ${expected}\n  got      ${hash}\nRefusing to bundle it.` };
  }
  if (requireVoice) {
    return { ok: false, error: 'No expected checksum (scripts/vosk-model.sha256 or CUE_VOSK_MODEL_SHA256) and CUE_REQUIRE_VOICE=1: refusing to trust an unverified speech model.' };
  }
  // Trust on first use only for the official download, never for a local file.
  return downloaded ? { ok: true, record: true } : { ok: true, unverified: true };
}

/** Contents of the stamp file written next to the bundled model. */
export function stampText(sourceHash, bundledHash) {
  return `${sourceHash}  source-archive\n${bundledHash}  model.tar.gz\n`;
}

/** True if the stamp says the bundle came from `expectedSource` and is unchanged. */
export function stampValid(stamp, { expectedSource, bundledHash }) {
  const lines = String(stamp ?? '').trim().split(/\r?\n/);
  if (lines.length !== 2 || !expectedSource) return false;
  return readPin(lines[0]) === expectedSource && readPin(lines[1]) === bundledHash;
}

/**
 * The tar program to use. On Windows this is always Windows' own bsdtar,
 * which reads .zip files; a GNU tar earlier on PATH (Git Bash) cannot.
 */
export function tarCommand(platform, env) {
  if (platform !== 'win32') return 'tar';
  const winDir = env.SystemRoot || env.SYSTEMROOT || env.windir || 'C:\\Windows';
  return path.win32.join(winDir, 'System32', 'tar.exe');
}
