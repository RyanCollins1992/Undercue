// Window-to-window messages (Tauri events stay inside this app; nothing leaves the machine).
import { emit, listen, type UnlistenFn } from '@tauri-apps/api/event';
import { isTauri } from './platform';

export type CueEvent =
  | { type: 'demo-updated'; id: string }
  | { type: 'prefs-changed' }
  | { type: 'prompter-load'; id: string; meeting?: boolean }
  | { type: 'prompter-state'; open: boolean; demoId?: string; meeting?: boolean };

const CHANNEL = 'cue';

export function send(e: CueEvent) {
  if (isTauri()) emit(CHANNEL, e).catch(() => {});
}

export function subscribe(fn: (e: CueEvent) => void): () => void {
  if (!isTauri()) return () => {};
  let un: UnlistenFn | null = null;
  let dead = false;
  listen<CueEvent>(CHANNEL, ev => fn(ev.payload)).then(u => { if (dead) u(); else un = u; });
  return () => { dead = true; un?.(); };
}
