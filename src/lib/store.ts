// Local storage API. In the desktop app every call goes to the Rust commands in
// src-tauri/src/storage.rs (files in the user's app data folder). In a plain
// browser (dev preview / UI tests) an in-memory + localStorage fallback is used.

import { invoke } from '@tauri-apps/api/core';
import { Demo, mergePrefs, Prefs, SourceKind, validateDemo } from '../model';
import { isTauri } from './platform';
import { serialQueue } from './queue';
import { applyMergePatch } from './mergePatch';
import { parseLibrary, type Library } from './library';

/** Set when the native side has just repaired a damaged settings file. */
export type PrefsNotice = 'restored' | 'reset';

/** An earlier version of a script. `version` is when it was kept, in milliseconds. */
export interface ScriptVersion { version: number; updatedAt: string; sections: number }

export interface Store {
  /** Every script, and any that were just repaired or can't be opened. */
  listDemos(): Promise<Library>;
  loadDemo(id: string): Promise<Demo>;
  saveDemo(d: Demo): Promise<void>;
  /** Keeps the saved script as an earlier version. Fails if there is no copy. (Saving also keeps one about every ten minutes.) */
  keepVersion(id: string): Promise<void>;
  /** Earlier versions, newest first. */
  listVersions(id: string): Promise<ScriptVersion[]>;
  loadVersion(id: string, version: number): Promise<Demo>;
  deleteDemo(id: string): Promise<void>;
  /** Keeps the imported file, in place of any earlier one. */
  saveSource(id: string, kind: SourceKind, bytes: Uint8Array): Promise<void>;
  readSource(id: string, kind: SourceKind): Promise<Uint8Array>;
  copySource(from: string, to: string): Promise<void>;
  loadPrefs(): Promise<Prefs>;
  /** Applies a JSON merge patch to the saved settings and returns the result. */
  updatePrefs(patch: Record<string, unknown>): Promise<Prefs>;
  /** The repair notice from the last settings call in this window, once. */
  takePrefsNotice(): PrefsNotice | null;
  dataDir(): Promise<string>;
}

// The Rust file commands run off the main thread, so two calls can overlap.
// Each window sends its calls through one queue so they still finish in the
// order they were made (an older autosave can never overwrite a newer one).
const queued = serialQueue();

let prefsNotice: PrefsNotice | null = null;
function prefsReply(raw: unknown): Prefs {
  const reply = (raw && typeof raw === 'object' ? raw : {}) as { prefs?: unknown; notice?: unknown };
  if (reply.notice === 'restored' || reply.notice === 'reset') prefsNotice = reply.notice;
  return mergePrefs(reply.prefs);
}

const tauriStore: Store = {
  listDemos: () => queued(async () => parseLibrary(await invoke('list_demos'))),
  loadDemo: (id) => queued(async () => {
    const d = validateDemo(await invoke('load_demo', { id }));
    if (!d) throw new Error('This script file is damaged.');
    return d;
  }),
  saveDemo: (d) => queued(() => invoke('save_demo', { id: d.id, demo: d })),
  keepVersion: (id) => queued(() => invoke('keep_version', { id })),
  listVersions: (id) => queued(() => invoke('list_versions', { id })),
  loadVersion: (id, version) => queued(async () => {
    const d = validateDemo(await invoke('load_version', { id, version }));
    if (!d) throw new Error('This version is damaged.');
    return d;
  }),
  deleteDemo: (id) => queued(() => invoke('delete_demo', { id })),
  saveSource: (id, kind, bytes) => queued(() => invoke('save_source_file', bytes, { headers: { 'x-demo-id': id, 'x-source-kind': kind } })),
  readSource: (id, kind) => queued(async () => {
    const buf = await invoke<ArrayBuffer>('read_source_file', { id, kind });
    return new Uint8Array(buf);
  }),
  copySource: (fromId, toId) => queued(() => invoke('copy_source_file', { fromId, toId })),
  loadPrefs: () => queued(async () => prefsReply(await invoke('load_prefs'))),
  updatePrefs: (patch) => queued(async () => prefsReply(await invoke('update_prefs', { patch }))),
  takePrefsNotice() { const n = prefsNotice; prefsNotice = null; return n; },
  dataDir: () => invoke<string>('data_dir'),
};

// ---- browser fallback (development only) ----
const sources = new Map<string, Uint8Array>();
const LS = 'cue-dev-';
const browserStore: Store = {
  async listDemos() {
    return parseLibrary({
      demos: Object.keys(localStorage).filter(k => k.startsWith(LS + 'demo-')).map(k => JSON.parse(localStorage.getItem(k) || 'null')),
    });
  },
  async loadDemo(id) {
    const d = validateDemo(JSON.parse(localStorage.getItem(LS + 'demo-' + id) || 'null'));
    if (!d) throw new Error('Script not found');
    return d;
  },
  async saveDemo(d) { localStorage.setItem(LS + 'demo-' + d.id, JSON.stringify(d)); },
  async keepVersion() { /* only the desktop app keeps versions */ },
  async listVersions() { return []; },
  async loadVersion() { throw new Error('Earlier versions are kept only by the desktop app'); },
  async deleteDemo(id) { localStorage.removeItem(LS + 'demo-' + id); sources.delete(id); },
  async saveSource(id, _kind, bytes) { sources.set(id, bytes); },
  async readSource(id) { const b = sources.get(id); if (!b) throw new Error('The original file is not stored with this script'); return b; },
  async copySource(a, b) { const s = sources.get(a); if (s) sources.set(b, s); },
  async loadPrefs() { return mergePrefs(JSON.parse(localStorage.getItem(LS + 'prefs') || 'null')); },
  async updatePrefs(patch) {
    const next = applyMergePatch(JSON.parse(localStorage.getItem(LS + 'prefs') || 'null'), patch);
    localStorage.setItem(LS + 'prefs', JSON.stringify(next));
    return mergePrefs(next);
  },
  takePrefsNotice: () => null,
  async dataDir() { return '(browser preview — data kept in this browser only)'; },
};

export const store: Store = isTauri() ? tauriStore : browserStore;
