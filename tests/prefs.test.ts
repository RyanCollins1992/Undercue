// Two windows changing settings at the same time must not undo each other.
// The store is faked in memory; each window gets its own copy of prefs.ts.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PREFS, mergePrefs, type Prefs } from '../src/model';
import { applyMergePatch } from '../src/lib/mergePatch';

const disk = vi.hoisted(() => ({ value: null as unknown, writes: 0, delay: 0 }));
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

vi.mock('../src/lib/events', () => ({ send: vi.fn() }));
vi.mock('../src/lib/store', () => ({
  store: {
    async loadPrefs() { await wait(disk.delay); return mergePrefs(structuredClone(disk.value)); },
    async updatePrefs(patch: Record<string, unknown>) {
      await wait(disk.delay);
      disk.value = applyMergePatch(disk.value, patch);
      disk.writes++;
      return mergePrefs(structuredClone(disk.value));
    },
  },
}));

async function openWindow() {
  vi.resetModules();
  return (await import('../src/lib/prefs')).updatePrefs;
}

beforeEach(() => { disk.value = null; disk.writes = 0; disk.delay = 0; });

describe('updatePrefs', () => {
  it('keeps changes made in two windows at the same time', async () => {
    const mainWindow = await openWindow();
    const prompter = await openWindow();
    disk.delay = 10; // both windows read the settings before either writes
    await Promise.all([
      mainWindow(p => { p.theme = 'light'; }),
      prompter(p => { p.prompter.compactRect = { x: 10, y: 20, w: 300, h: 200 }; }),
    ]);
    const saved = mergePrefs(disk.value);
    expect(saved.theme).toBe('light');
    expect(saved.prompter.compactRect).toEqual({ x: 10, y: 20, w: 300, h: 200 });
  });

  it('adds the quick answers keys to older settings, after an action that already uses them', () => {
    // hotkeys are registered in this order, so the action you chose them for keeps them
    const { shortcuts } = mergePrefs({ shortcuts: { next: 'Control+Alt+Q' } });
    expect(shortcuts.quickAnswers).toBe('Control+Alt+Q');
    const using = Object.entries(shortcuts).filter(([, keys]) => keys === 'Control+Alt+Q').map(([action]) => action);
    expect(using).toEqual(['next', 'quickAnswers']);
  });

  it('applies one window\'s changes in order', async () => {
    const update = await openWindow();
    const toggle = (p: Prefs) => { p.theme = p.theme === 'dark' ? 'light' : 'dark'; };
    await Promise.all([update(toggle), update(toggle)]);
    expect(mergePrefs(disk.value).theme).toBe('dark');
  });

  it('returns the saved settings, including the other window\'s changes', async () => {
    const mainWindow = await openWindow();
    const prompter = await openWindow();
    await prompter(p => { p.prompter.fontSize = 40; });
    const result = await mainWindow(p => { p.theme = 'light'; });
    expect(result.theme).toBe('light');
    expect(result.prompter.fontSize).toBe(40);
  });

  it('writes nothing when nothing changed', async () => {
    const update = await openWindow();
    const result = await update(() => {});
    expect(disk.writes).toBe(0);
    expect(result).toEqual(DEFAULT_PREFS);
  });

  it('removes a deleted session', async () => {
    const update = await openWindow();
    await update(p => { p.sessions.a = { current: 1, completed: [], history: [] }; p.sessions.b = { current: 2, completed: [], history: [] }; });
    await update(p => { delete p.sessions.a; });
    expect(Object.keys(mergePrefs(disk.value).sessions)).toEqual(['b']);
  });
});
