// Read-modify-write helper so the main window and the teleprompter never
// overwrite each other's preference changes.
import type { Prefs } from '../model';
import { store } from './store';
import { send } from './events';

let chain: Promise<unknown> = Promise.resolve();

export function updatePrefs(fn: (p: Prefs) => Prefs | void): Promise<Prefs> {
  const run = chain.then(async () => {
    const cur = await store.loadPrefs();
    const next = (fn(cur) as Prefs | undefined) ?? cur;
    await store.savePrefs(next);
    send({ type: 'prefs-changed' });
    return next;
  });
  chain = run.catch(() => {});
  return run;
}
