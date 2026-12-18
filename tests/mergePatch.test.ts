import { describe, expect, it } from 'vitest';
import { applyMergePatch, makeMergePatch } from '../src/lib/mergePatch';

describe('makeMergePatch', () => {
  it('is empty when nothing changed', () => {
    const p = { theme: 'dark', prompter: { fontSize: 22, meeting: { anchor: 'top-center' } }, sessions: {} };
    expect(makeMergePatch(p, structuredClone(p))).toEqual({});
  });

  it('contains only the settings that changed, nested', () => {
    const before = { theme: 'dark', prompter: { fontSize: 22, opacity: 0.9, meeting: { anchor: 'top-center', readingLine: 0.3 } } };
    const after = { theme: 'dark', prompter: { fontSize: 30, opacity: 0.9, meeting: { anchor: 'top-left', readingLine: 0.3 } } };
    expect(makeMergePatch(before, after)).toEqual({ prompter: { fontSize: 30, meeting: { anchor: 'top-left' } } });
  });

  it('marks removed and undefined keys with null', () => {
    const before = { sessions: { a: { current: 1 }, b: { current: 2 } }, lastOpenedDemo: 'a' };
    const after = { sessions: { b: { current: 2 } }, lastOpenedDemo: undefined };
    expect(makeMergePatch(before, after)).toEqual({ sessions: { a: null }, lastOpenedDemo: null });
  });

  it('sends arrays and new objects whole', () => {
    const before = { sessions: { a: { current: 1, completed: ['s1'], history: [0] } } };
    const after = { sessions: { a: { current: 2, completed: ['s1', 's2'], history: [0, 1] } }, prompter: { compactRect: { x: 1, y: 2, w: 3, h: 4 } } };
    expect(makeMergePatch(before, after)).toEqual({
      sessions: { a: { current: 2, completed: ['s1', 's2'], history: [0, 1] } },
      prompter: { compactRect: { x: 1, y: 2, w: 3, h: 4 } },
    });
  });

  it('round-trips: applying the patch to the old settings gives the new ones', () => {
    const before = { theme: 'dark', ai: { mode: 'off', model: 'phi4-mini' }, sessions: { a: { current: 1, history: [0] } }, lastOpenedDemo: 'a' };
    const after = { theme: 'light', ai: { mode: 'local', model: 'phi4-mini' }, sessions: { b: { current: 0, history: [] } } };
    expect(applyMergePatch(before, makeMergePatch(before, after))).toEqual(after);
  });
});

describe('applyMergePatch', () => {
  it('follows RFC 7396 for the cases settings use', () => {
    expect(applyMergePatch({ a: 'b' }, { a: 'c' })).toEqual({ a: 'c' });
    expect(applyMergePatch({ a: 'b', b: 'c' }, { a: null })).toEqual({ b: 'c' });
    expect(applyMergePatch({ a: { b: 'c' } }, { a: { b: 'd', c: null } })).toEqual({ a: { b: 'd' } });
    expect(applyMergePatch({ a: [{ b: 'c' }] }, { a: [1] })).toEqual({ a: [1] });
    expect(applyMergePatch(null, { a: { bb: { ccc: null } } })).toEqual({ a: { bb: {} } });
  });

  it('does not change the object it was given', () => {
    const target = { a: { b: 1 } };
    applyMergePatch(target, { a: { b: 2 } });
    expect(target).toEqual({ a: { b: 1 } });
  });

  it('treats __proto__ as an ordinary key', () => {
    const out = applyMergePatch({}, JSON.parse('{"__proto__":{"polluted":true}}')) as Record<string, unknown>;
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.keys(out)).toEqual(['__proto__']);
  });
});
