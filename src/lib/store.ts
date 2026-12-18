// Local storage API. In the desktop app every call goes to the Rust commands in
// src-tauri/src/storage.rs (files in the user's app data folder). In a plain
// browser (dev preview / UI tests) an in-memory + localStorage fallback is used.

import { invoke } from '@tauri-apps/api/core';
import { Demo, mergePrefs, Prefs, validateDemo } from '../model';
import { isTauri } from './platform';
import { serialQueue } from './queue';

export interface Store {
  listDemos(): Promise<Demo[]>;
  loadDemo(id: string): Promise<Demo>;
  saveDemo(d: Demo): Promise<void>;
  deleteDemo(id: string): Promise<void>;
  savePdf(id: string, bytes: Uint8Array): Promise<void>;
  readPdf(id: string): Promise<Uint8Array>;
  copyPdf(from: string, to: string): Promise<void>;
  loadPrefs(): Promise<Prefs>;
  savePrefs(p: Prefs): Promise<void>;
  dataDir(): Promise<string>;
}

// The Rust file commands run off the main thread, so two calls can overlap.
// Each window sends its calls through one queue so they still finish in the
// order they were made (an older autosave can never overwrite a newer one).
const queued = serialQueue();

const tauriStore: Store = {
  listDemos: () => queued(async () => {
    const raw = await invoke<unknown[]>('list_demos');
    return raw.map(validateDemo).filter((d): d is Demo => !!d);
  }),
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
  loadPrefs: () => queued(async () => mergePrefs(await invoke('load_prefs'))),
  savePrefs: (prefs) => queued(() => invoke('save_prefs', { prefs })),
  dataDir: () => invoke<string>('data_dir'),
};

// ---- browser fallback (development only) ----
const pdfs = new Map<string, Uint8Array>();
const LS = 'cue-dev-';
const browserStore: Store = {
  async listDemos() {
    return Object.keys(localStorage).filter(k => k.startsWith(LS + 'demo-'))
      .map(k => validateDemo(JSON.parse(localStorage.getItem(k) || 'null'))).filter((d): d is Demo => !!d);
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
  async savePrefs(p) { localStorage.setItem(LS + 'prefs', JSON.stringify(p)); },
  async dataDir() { return '(browser preview — data kept in this browser only)'; },
};

export const store: Store = isTauri() ? tauriStore : browserStore;
