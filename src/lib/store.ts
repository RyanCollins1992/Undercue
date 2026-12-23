// Local storage API. In the desktop app every call goes to the Rust commands in
// src-tauri/src/storage.rs (files in the user's app data folder). In a plain
// browser (dev preview / UI tests) an in-memory + localStorage fallback is used.

import { invoke } from '@tauri-apps/api/core';
import { Demo, mergePrefs, Prefs, validateDemo } from '../model';
import { isTauri } from './platform';
import { serialQueue } from './queue';
import { applyMergePatch } from './mergePatch';
import { parseLibrary, type Library } from './library';

/** Set when the native side has just repaired a damaged settings file. */
export type PrefsNotice = 'restored' | 'reset';

export interface Store {
  /** Every script, and any that were just repaired or can't be opened. */
  listDemos(): Promise<Library>;
  loadDemo(id: string): Promise<Demo>;
  saveDemo(d: Demo): Promise<void>;
  deleteDemo(id: string): Promise<void>;
  savePdf(id: string, bytes: Uint8Array): Promise<void>;
  readPdf(id: string): Promise<Uint8Array>;
  copyPdf(from: string, to: string): Promise<void>;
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
  deleteDemo: (id) => queued(() => invoke('delete_demo', { id })),
  savePdf: (id, bytes) => queued(() => invoke('save_source_pdf', bytes, { headers: { 'x-demo-id': id } })),
  readPdf: (id) => queued(async () => {
    const buf = await invoke<ArrayBuffer>('read_source_pdf', { id });
    return new Uint8Array(buf);
  }),
  copyPdf: (fromId, toId) => queued(() => invoke('copy_source_pdf', { fromId, toId })),
  loadPrefs: () => queued(async () => prefsReply(await invoke('load_prefs'))),
  updatePrefs: (patch) => queued(async () => prefsReply(await invoke('update_prefs', { patch }))),
  takePrefsNotice() { const n = prefsNotice; prefsNotice = null; return n; },
  dataDir: () => invoke<string>('data_dir'),
};

// ---- browser fallback (development only) ----
const pdfs = new Map<string, Uint8Array>();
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
  async deleteDemo(id) { localStorage.removeItem(LS + 'demo-' + id); pdfs.delete(id); },
  async savePdf(id, bytes) { pdfs.set(id, bytes); },
  async readPdf(id) { const b = pdfs.get(id); if (!b) throw new Error('No source PDF stored for this script'); return b; },
  async copyPdf(a, b) { const p = pdfs.get(a); if (p) pdfs.set(b, p); },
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
