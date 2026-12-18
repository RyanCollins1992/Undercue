// Read-modify-write helper. Updates made in the same window are applied one at
// a time. Updates from different windows can still interleave and lose a change,
// because each window has its own queue (fix planned: docs/PLAN.md, Stage 4).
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
