// Checksum rules for the bundled speech model (scripts/model-pin.mjs).
// No network: every case uses made-up hashes.
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JavaScript build script, no type declarations
import { checkArchive, readPin, stampText, stampValid, tarCommand } from '../scripts/model-pin.mjs';

const A = 'a'.repeat(64);
const B = 'b'.repeat(64);
const C = 'c'.repeat(64);

describe('readPin', () => {
  it('reads the first field of a sha256sum line', () => {
    expect(readPin(`${A}  vosk-model-small-en-us-0.15.zip\n`)).toBe(A);
    expect(readPin(A.toUpperCase())).toBe(A);
  });
  it('rejects anything that is not a SHA-256', () => {
    expect(readPin('')).toBe('');
    expect(readPin('not-a-hash  file.zip')).toBe('');
    expect(readPin('abc123')).toBe('');
  });
});

describe('checkArchive', () => {
  it('accepts a download that matches the pin', () => {
    expect(checkArchive({ hash: A, pinned: A, downloaded: true })).toEqual({ ok: true });
  });
  it('refuses a download that does not match the pin', () => {
    const r = checkArchive({ hash: B, pinned: A, downloaded: true });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/mismatch/);
  });
  it('checks a local file against the pin too', () => {
    expect(checkArchive({ hash: A, pinned: A, downloaded: false })).toEqual({ ok: true });
    expect(checkArchive({ hash: B, pinned: A, downloaded: false }).ok).toBe(false);
  });
  it('lets CUE_VOSK_MODEL_SHA256 take precedence over the pin', () => {
    expect(checkArchive({ hash: C, pinned: A, override: C, downloaded: false })).toEqual({ ok: true });
    expect(checkArchive({ hash: A, pinned: A, override: C, downloaded: false }).ok).toBe(false);
  });
  it('trusts a first download once and asks to record it', () => {
    expect(checkArchive({ hash: A, downloaded: true })).toEqual({ ok: true, record: true });
  });
  it('never records a pin from a local file', () => {
    expect(checkArchive({ hash: A, downloaded: false })).toEqual({ ok: true, unverified: true });
  });
  it('refuses anything unverified when voice is required', () => {
    const r = checkArchive({ hash: A, downloaded: true, requireVoice: true });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/refusing/i);
    expect(checkArchive({ hash: A, pinned: A, downloaded: true, requireVoice: true })).toEqual({ ok: true });
  });
});

describe('stamp for an already-bundled model', () => {
  const stamp = stampText(A, B);
  it('is valid when the source and the bundled file both match', () => {
    expect(stampValid(stamp, { expectedSource: A, bundledHash: B })).toBe(true);
    expect(stampValid(stamp.replace(/\n/g, '\r\n'), { expectedSource: A, bundledHash: B })).toBe(true);
  });
  it('is invalid when the pin changed', () => {
    expect(stampValid(stamp, { expectedSource: C, bundledHash: B })).toBe(false);
  });
  it('is invalid when the bundled file changed', () => {
    expect(stampValid(stamp, { expectedSource: A, bundledHash: C })).toBe(false);
  });
  it('is invalid when missing, damaged or with nothing to compare against', () => {
    expect(stampValid('', { expectedSource: A, bundledHash: B })).toBe(false);
    expect(stampValid('garbage', { expectedSource: A, bundledHash: B })).toBe(false);
    expect(stampValid(stamp, { expectedSource: '', bundledHash: B })).toBe(false);
  });
});

describe('tarCommand', () => {
  it("uses Windows' own tar on Windows, whatever is first on PATH", () => {
    expect(tarCommand('win32', { SystemRoot: 'C:\\WINDOWS' })).toBe('C:\\WINDOWS\\System32\\tar.exe');
    expect(tarCommand('win32', { windir: 'D:\\Win' })).toBe('D:\\Win\\System32\\tar.exe');
    expect(tarCommand('win32', {})).toBe('C:\\Windows\\System32\\tar.exe');
  });
  it('uses tar from PATH elsewhere', () => {
    expect(tarCommand('linux', {})).toBe('tar');
    expect(tarCommand('darwin', {})).toBe('tar');
  });
});
