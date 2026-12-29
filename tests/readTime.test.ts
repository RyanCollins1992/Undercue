import { describe, expect, it } from 'vitest';
import { DEFAULT_PREFS, blankSection, mergePrefs, type Section } from '../src/model';
import { DEFAULT_PACE, PaceMeter, paceToSave, planTalk, sayTime, sectionSeconds, startOf, talkClock, timeState, usablePace, wordsBefore, wordsToSay } from '../src/lib/readTime';

const words = (n: number) => `<p>${Array.from({ length: n }, (_, i) => `word${i}`).join(' ')}</p>`;
const sec = (over: Partial<Section>): Section => ({ ...blankSection('S'), ...over });

describe('counting the words to say', () => {
  it('counts words across paragraphs, lists and line breaks', () => {
    expect(wordsToSay('<p>Hello there</p><p>one<br>two</p><ul><li>three</li><li>four</li></ul>')).toBe(6);
  });
  it('leaves out action cues, which are done and not said', () => {
    expect(wordsToSay('<p>Welcome everyone</p><h3>Click the <b>big</b> button</h3><p>Thanks</p>')).toBe(3);
  });
  it('does not split a word that is partly bold', () => {
    expect(wordsToSay('<p>un<b>der</b>cue works</p>')).toBe(2);
  });
  it('ignores punctuation standing alone and coded spaces', () => {
    expect(wordsToSay('<p>one&nbsp;two – three &amp; four</p>')).toBe(4);
    expect(wordsToSay('<p>don&#39;t stop</p>')).toBe(2);
  });
  it('counts words in other alphabets and numbers', () => {
    expect(wordsToSay('<p>Привет мир 42 café</p>')).toBe(4);
  });
  it('gives 0 for an empty script', () => {
    expect(wordsToSay('')).toBe(0);
    expect(wordsToSay('<p></p>')).toBe(0);
  });
  it('stays quick on a damaged script', () => {
    const t = performance.now();
    for (const bad of ['<h3>', '<', '</h3', '<h3 ', '&']) wordsToSay(bad.repeat(200_000));
    expect(performance.now() - t).toBeLessThan(2000);
  });
});

describe('estimating', () => {
  it('uses the pace it is given', () => {
    const s = sec({ script: words(140) });
    expect(sectionSeconds(s, 140)).toBe(60);
    expect(sectionSeconds(s, 70 * 2 + 140)).toBeLessThan(60);
  });
  it('falls back to the usual pace when the saved one makes no sense', () => {
    for (const bad of [0, -5, NaN, Infinity, '150', null, undefined]) expect(usablePace(bad)).toBe(DEFAULT_PACE);
    expect(usablePace(10)).toBe(80);
    expect(usablePace(900)).toBe(220);
    expect(usablePace(155)).toBe(155);
  });
  it('is part of the settings, and a damaged value is repaired', () => {
    expect(DEFAULT_PREFS.prompter.pace).toBe(DEFAULT_PACE);
    expect(mergePrefs({ prompter: { pace: 0 } }).prompter.pace).toBe(DEFAULT_PACE);
    expect(mergePrefs({ prompter: { pace: 170 } }).prompter.pace).toBe(170);
    expect(mergePrefs({}).prompter.pace).toBe(DEFAULT_PACE);
  });
  it('is written in plain words, rounded', () => {
    expect([0, 3, 42, 60, 84, 119, 605, 3600, 5400].map(sayTime))
      .toEqual(['', '5 sec', '40 sec', '1 min', '1 min 20 sec', '2 min', '10 min', '1 hr', '1 hr 30 min']);
  });
});

describe('the plan for a talk', () => {
  const run = [sec({ minutes: 2 }), sec({ script: words(140) }), sec({ minutes: 3 })];
  it('uses planned minutes, and the estimate where there are none', () => {
    const p = planTalk(run, 140);
    expect(p.planned).toBe(true);
    expect(p.starts).toEqual([0, 120, 180]);
    expect(p.total).toBe(360);
  });
  it('has no plan when no section has planned minutes', () => {
    expect(planTalk([sec({ script: words(140) }), sec({ minutes: 0 }), sec({ minutes: -4 })], 140)).toMatchObject({ planned: false, total: 60 });
  });
});

describe('ahead or behind', () => {
  const run = [sec({ id: 'a', minutes: 2 }), sec({ id: 'b', minutes: 1 }), sec({ id: 'c', minutes: 3 })];
  const plan = planTalk(run, 140);
  const open = (cur: number, timer = 0) => startOf(null, 'd', run, cur, timer);
  const at = (timer: number, cur: number, start = open(0)) => talkClock(plan, start, run, cur, timer);
  const text = (timer: number, cur: number, start = open(0)) => at(timer, cur, start).keeping?.text;
  it('is on time anywhere inside the section planned for now', () => {
    expect([0, 60, 120].map(t => at(t, 0).keeping)).toEqual(Array(3).fill({ state: 'ok', text: 'On time' }));
  });
  it('allows half a minute before saying anything', () => {
    expect(text(149, 0)).toBe('On time');
    expect(at(151, 0).keeping).toEqual({ state: 'behind', text: '1 min behind' });
    expect(text(91, 1)).toBe('On time');
    expect(at(89, 1).keeping).toEqual({ state: 'ahead', text: '1 min ahead' });
  });
  it('counts whole minutes', () => {
    expect(text(360, 1)).toBe('3 min behind');
    expect(text(0, 2)).toBe('3 min ahead');
  });
  it('has nothing to compare without a plan', () => {
    expect(talkClock(planTalk([sec({ id: 'a', script: words(9) })], 140), open(0), [sec({ id: 'a' })], 0, 500)).toMatchObject({ keeping: null, state: 'ok' });
  });
  it('is measured from the section the talk was started at, and so is the limit it shows', () => {
    const start = open(2, 5);
    expect(text(5, 2, start)).toBe('On time');
    expect(at(5, 2, start).limit).toBe(185);          // 3 minutes, not the whole 6
    expect(at(184, 2, start).state).toBe('soon');
    expect(at(186, 2, start).state).toBe('over');
    expect(text(245, 2, start)).toBe('1 min behind');
  });
  it('starts again from an earlier section chosen in the first minute', () => {
    const start = startOf(open(2, 5), 'd', run, 0, 40);
    expect(start).toMatchObject({ section: 'a', at: 40 });
    expect(startOf(open(2, 5), 'd', run, 0, 65)).toMatchObject({ section: 'a' });
  });
  /** Runs the clock second by second through [timer, section] steps, up to `end`. */
  const present = (steps: [number, number][], end: number, from: number) => {
    let start = open(from), cur = from;
    for (let s = 0; s <= end; s++) { cur = steps.findLast(x => x[0] <= s)?.[1] ?? from; start = startOf(start, 'd', run, cur, s); }
    return at(end, cur, start);
  };
  it('keeps the start when the presenter goes back for a moment, and says nothing until they return', () => {
    expect(present([[300, 0]], 330, 1)).toMatchObject({ keeping: null, state: 'ok' });
    expect(present([[300, 0], [330, 1]], 330, 1)).toMatchObject({ keeping: { text: '5 min behind' }, state: 'over' });
    expect(present([[300, 1], [310, 0], [320, 1], [330, 2]], 330, 2).state).toBe('over');
    // each look back is timed on its own
    expect(present([[300, 0], [340, 1], [400, 0], [440, 1]], 440, 1).state).toBe('over');
  });
  it('starts again from the earlier section when the presenter stays there', () => {
    // opened early at the saved place (section 3), then presented from section 1 at 3:00
    const talk: [number, number][] = [[180, 0], [300, 1], [360, 2]];
    expect(present(talk, 180, 2)).toMatchObject({ keeping: null, state: 'ok' });
    expect(present(talk, 241, 2)).toMatchObject({ limit: 540, state: 'ok', keeping: { text: 'On time' } });
    expect(present(talk, 330, 2)).toMatchObject({ limit: 540, state: 'ok', keeping: { text: 'On time' } });
    expect(present(talk, 400, 2)).toMatchObject({ limit: 540, state: 'ok', keeping: { text: 'On time' } });
    expect(present(talk, 541, 2).state).toBe('over');
  });
  it('counts from the earliest section reached', () => {
    expect(present([[180, 1], [185, 0]], 250, 2)).toMatchObject({ limit: 545 });
  });
  it('keeps the start when its section is deleted or moved, and starts again for another script', () => {
    const start = open(1, 10);
    expect(startOf(start, 'd', [run[0], run[2]], 1, 300)).toBe(start);
    expect(talkClock(planTalk([run[0], run[2]], 140), start, [run[0], run[2]], 1, 20).limit).toBe(190);
    expect(startOf(start, 'd', [run[1], run[0], run[2]], 1, 300)).toBe(start);
    expect(startOf(start, 'other', run, 1, 3)).toMatchObject({ demo: 'other', section: 'b', at: 3 });
  });
});

describe('time running short', () => {
  it('warns in the last fifth, then says when it is over', () => {
    expect([0, 95, 96, 119, 120, 121].map(t => timeState(t, 120))).toEqual(['ok', 'ok', 'soon', 'soon', 'soon', 'over']);
  });
  it('gives at least 15 seconds of warning, and at most 2 minutes', () => {
    expect(timeState(14, 30)).toBe('ok');
    expect(timeState(15, 30)).toBe('soon');
    expect(timeState(3600 - 121, 3600)).toBe('ok');
    expect(timeState(3600 - 120, 3600)).toBe('soon');
  });
  it('says nothing when there is no limit', () => {
    expect(timeState(500, 0)).toBe('ok');
  });
});

describe('measuring the pace from voice following', () => {
  const talk = (m: PaceMeter, wordsPerSec: number, secs: number, from = 0, pos = 0) => {
    for (let t = 1; t <= secs; t++) m.add((from + t) * 1000, Math.round(pos + t * wordsPerSec));
  };
  it('says nothing until there is a minute of speech', () => {
    const m = new PaceMeter(); talk(m, 2.5, 60); // 59 seconds between the first word and the last
    expect(m.pace()).toBeNull();
    m.add(61_000, 152);
    expect(m.pace()).not.toBeNull();
  });
  it('gives words per minute', () => {
    const m = new PaceMeter(); talk(m, 2.5, 90);
    expect(m.pace()).toBeCloseTo(150, 0);
  });
  it('stays within what the setting allows', () => {
    const slow = new PaceMeter(), fast = new PaceMeter();
    talk(slow, 0.5, 90); talk(fast, 5, 90);
    expect([slow.pace(), fast.pace()]).toEqual([80, 220]);
  });
  it('ignores a long pause', () => {
    const m = new PaceMeter(); talk(m, 2.5, 61); m.add(67_100, 154);
    talk(m, 2.5, 5, 67.1, 154);
    expect(m.pace()).toBeCloseTo(150, 0);
  });
  it('ignores skipped text', () => {
    const m = new PaceMeter(); talk(m, 2.5, 61); m.add(62_000, 172);
    talk(m, 2.5, 5, 62, 172);
    expect(m.pace()).toBeCloseTo(150, 0);
  });
  it('ignores going back to read a part again', () => {
    const m = new PaceMeter(); talk(m, 2.5, 80); m.add(81_000, 100);
    talk(m, 2.5, 80, 81, 100);
    expect(m.pace()).toBeCloseTo(150, 0);
  });
  it('does not count words twice when the place wobbles', () => {
    const m = new PaceMeter();
    for (let s = 1, pos = 0; s <= 100; s++) { pos += 2.5; m.add(s * 1000, pos); m.add(s * 1000 + 300, pos - 2); m.add(s * 1000 + 600, pos); }
    expect(Math.abs(m.pace()! - 150)).toBeLessThan(2);
  });
  it('does not count the gap between two sections', () => {
    const m = new PaceMeter();
    talk(m, 2.5, 40); m.lift(); m.add(44_000, 125); talk(m, 2.5, 40, 44, 125);
    expect(m.pace()).toBeCloseTo(150, 0);
  });
  it('counts words the way the estimate does', () => {
    const text = 'Open the follow-up and sign-off list';
    expect([0, 5, 9, 16, 19, 23, 28, 32].map(i => wordsBefore(text)(i))).toEqual([0, 1, 2, 2, 3, 4, 4, 5]);
  });
});

describe('saving the measured pace', () => {
  it('saves only a real difference, to the nearest 5', () => {
    expect(paceToSave(140, 151)).toBe(150);
    expect(paceToSave(140, 128.4)).toBe(130);
    expect(paceToSave(140, 146)).toBeNull();
    expect(paceToSave(140, null)).toBeNull();
  });
  it('does not flip between two values', () => {
    let saved = 140, saves = 0;
    for (const m of [151, 152.4, 152.6, 152.4, 152.6, 147.4, 147.6, 153]) { const v = paceToSave(saved, m); if (v) { saved = v; saves++; } }
    expect([saved, saves]).toEqual([150, 1]);
  });
});
