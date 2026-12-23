// Damaged scripts are reported to the user instead of silently vanishing.
import { describe, expect, it } from 'vitest';
import { onceUntilFixed, parseLibrary, scriptProblemText, type ScriptProblem } from '../src/lib/library';
import { blankDemo } from '../src/model';

describe('library reply', () => {
  it('keeps the scripts and the problems', () => {
    const d = blankDemo('Toast');
    const lib = parseLibrary({ demos: [d, null], problems: [{ id: 'a', name: 'Toast', kind: 'restored' }, { id: 'b', name: null, kind: 'damaged' }] });
    expect(lib.demos.map(x => x.name)).toEqual(['Toast']);
    expect(lib.problems).toEqual([{ id: 'a', name: 'Toast', kind: 'restored' }, { id: 'b', name: undefined, kind: 'damaged' }]);
  });

  it('survives a reply it does not understand', () => {
    for (const raw of [null, undefined, 'x', [], { demos: 1, problems: 'y' }]) expect(parseLibrary(raw)).toEqual({ demos: [], problems: [] });
    expect(parseLibrary({ problems: [null, { id: 1, kind: 'damaged' }, { id: 'a', kind: 'other' }] }).problems).toEqual([]);
  });
});

describe('messages', () => {
  it('names a restored script and says to check recent changes', () => {
    const text = scriptProblemText({ id: 'a', name: 'Toast', kind: 'restored' });
    expect(text).toContain('“Toast” was damaged or missing');
    expect(text).toContain('last good copy');
    expect(text).toContain('most recent changes');
    expect(scriptProblemText({ id: 'a', kind: 'restored' })).toMatch(/^A script was damaged/);
  });

  it('does not claim a repair that failed', () => {
    const text = scriptProblemText({ id: 'a', name: 'Toast', kind: 'unrepaired' });
    expect(text).toContain('“Toast” is damaged');
    expect(text).toContain('could not repair');
    expect(text).not.toContain('put back');
    const fresh = onceUntilFixed();
    const lasting = parseLibrary({ problems: [{ id: 'a', name: 'Toast', kind: 'unrepaired' }] }).problems;
    expect(fresh(lasting)).toHaveLength(1);
    expect(fresh(lasting)).toEqual([]);
  });

  it('says where a script that cannot be opened is, and calls only damaged files damaged', () => {
    const damaged = scriptProblemText({ id: 'abc-1', kind: 'damaged' });
    const unreadable = scriptProblemText({ id: 'abc-1', kind: 'unreadable' });
    expect(damaged).toContain('demos\\abc-1');
    expect(damaged).toContain('no good copy');
    expect(unreadable).toContain('demos\\abc-1');
    expect(unreadable).not.toContain('damaged');
  });

  it('mentions a lasting problem once, again if it comes back, and every repair', () => {
    const fresh = onceUntilFixed();
    const bad: ScriptProblem = { id: 'a', kind: 'damaged' };
    const fixed: ScriptProblem = { id: 'b', kind: 'restored' };
    expect(fresh([bad, fixed])).toEqual([bad, fixed]);
    expect(fresh([bad, fixed])).toEqual([fixed]);
    expect(fresh([])).toEqual([]);
    expect(fresh([bad])).toEqual([bad]);
  });
});
