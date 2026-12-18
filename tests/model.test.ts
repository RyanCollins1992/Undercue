import { describe, expect, it } from 'vitest';
import { blankDemo, mergePrefs, validateDemo, DEFAULT_PREFS } from '../src/model';

describe('validateDemo', () => {
  it('accepts a valid demo unchanged in shape', () => {
    const d = blankDemo('Test');
    expect(validateDemo(JSON.parse(JSON.stringify(d)))).toEqual(d);
  });
  it('rejects unsafe ids and junk', () => {
    expect(validateDemo({ id: '../../x' })).toBeNull();
    expect(validateDemo(null)).toBeNull();
    expect(validateDemo('hello')).toBeNull();
  });
  it('repairs damaged fields', () => {
    const d = validateDemo({ id: 'abc', sections: [{ title: 5, kind: 'weird', script: null }, null] })!;
    expect(d.sections).toHaveLength(1);
    expect(d.sections[0]).toMatchObject({ title: 'Untitled section', kind: 'main', script: '' });
  });
});

describe('mergePrefs', () => {
  it('fills missing preferences with defaults', () => {
    const p = mergePrefs({ theme: 'light', prompter: { fontSize: 30 } });
    expect(p.theme).toBe('light');
    expect(p.prompter.fontSize).toBe(30);
    expect(p.prompter.opacity).toBe(DEFAULT_PREFS.prompter.opacity);
    expect(p.shortcuts.next).toBe(DEFAULT_PREFS.shortcuts.next);
  });
});
