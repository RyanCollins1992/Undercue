// Read-modify-write helper for settings. Only the settings that changed are sent
// (a JSON merge patch), and the native side applies them to the latest saved
// settings under a lock, so the main window and the teleprompter never undo
// each other's changes. Updates from one window are also applied one at a time.
import type { Prefs } from '../model';
import { store, type PrefsNotice } from './store';
import { send } from './events';
import { makeMergePatch } from './mergePatch';

let chain: Promise<unknown> = Promise.resolve();

export function updatePrefs(fn: (p: Prefs) => Prefs | void): Promise<Prefs> {
  const run = chain.then(async () => {
    const cur = await store.loadPrefs();
    const draft = structuredClone(cur);
    const next = (fn(draft) as Prefs | undefined) ?? draft;
    const patch = makeMergePatch(cur, next);
    if (Object.keys(patch).length === 0) return cur;
    const saved = await store.updatePrefs(patch);
    send({ type: 'prefs-changed' });
    return saved;
  });
  chain = run.catch(() => {});
  return run;
}

/** What to tell the user after a damaged settings file was repaired. */
export function prefsNoticeText(notice: PrefsNotice): string {
  return notice === 'restored'
    ? 'Your settings file was damaged, so Undercue put back the last good copy. The damaged file was kept as prefs.damaged.json in the data folder.'
    : 'Your settings file was damaged and no good copy was available, so your settings are back to their defaults. The damaged file was kept as prefs.damaged.json in the data folder.';
}
