import { describe, expect, it } from 'vitest';
import { Follower, similar, tokenize } from '../src/lib/voice/align';

const SCRIPT =
  'Welcome everyone. Today I will show how Acme Analytics turns raw sales data into a weekly report. ' +
  'First we open the dashboard and pick the last seven days. The revenue chart updates every five minutes ' +
  'from the connected sources. Then we export the table to a spreadsheet so finance can review it. ' +
  'Finally the report is emailed automatically every Monday morning at nine o\'clock.';

const words = (s: string) => s.toLowerCase().replace(/[^a-z' ]/g, ' ').split(/\s+/).filter(Boolean);
const idxOf = (f: Follower, w: string, after = 0) => f.tokens.findIndex((t, i) => i >= after && t.w === w);

/** Simulates a recogniser: grows a partial result word by word, finalising every n words. */
function speak(f: Follower, text: string, every = 6) {
  const ws = words(text);
  let utter: string[] = [];
  for (const w of ws) {
    utter.push(w);
    f.partialResult(utter.join(' '));
    if (utter.length >= every) { f.finalResult(utter.join(' ')); utter = []; }
  }
  if (utter.length) f.finalResult(utter.join(' '));
}

describe('tokenizer', () => {
  it('splits compound words and keeps numbers as skippable positions', () => {
    const t = tokenize('Open taskId TK-1001 on Juniper 2024.1');
    expect(t.map(x => x.w)).toEqual(['open', 'task', 'id', 'tk', '1001', 'on', 'juniper', '2024', '1']);
    expect(t.filter(x => x.skip).map(x => x.w)).toEqual(['1001', '2024', '1']);
  });
  it('matches close words', () => {
    expect(similar('approve', 'approves')).toBeGreaterThan(0.8);
    expect(similar('spreadshet', 'spreadsheet')).toBeGreaterThan(0.5);
    expect(similar('cat', 'dog')).toBe(0);
  });
});

describe('Follower', () => {
  it('follows a straight reading to the end of the section', () => {
    const f = new Follower(SCRIPT);
    speak(f, 'Welcome everyone today I will show how Acme Analytics turns raw sales data');
    expect(f.position).toBe(idxOf(f, 'data'));
    speak(f, 'into a weekly report first we open the dashboard and pick the last seven days');
    expect(f.position).toBe(idxOf(f, 'days'));
    expect(f.nearEnd()).toBe(false);
    speak(f, "the revenue chart updates every five minutes from the connected sources then we export the table to a spreadsheet so finance can review it finally the report is emailed automatically every monday morning at nine o'clock");
    expect(f.nearEnd()).toBe(true);
  });

  it('tolerates misrecognised words', () => {
    const f = new Follower(SCRIPT);
    speak(f, 'welcome everyone today I will show how acne analytic turns rule sales date into a weekly reports');
    expect(f.position).toBeGreaterThanOrEqual(idxOf(f, 'weekly'));
  });

  it('does not move on ad-libbing that is not in the script', () => {
    const f = new Follower(SCRIPT);
    speak(f, 'welcome everyone today I will show how acme analytics');
    const before = f.position;
    speak(f, 'sorry can you all hear me okay great thanks for joining so early');
    expect(f.position).toBe(before);
  });

  it('does not jump on a few common words', () => {
    const f = new Follower(SCRIPT);
    speak(f, 'welcome everyone today I will show');
    const before = f.position;
    speak(f, 'and the to it');
    expect(f.position).toBe(before);
  });

  it('follows a skipped sentence', () => {
    const f = new Follower(SCRIPT);
    speak(f, 'welcome everyone today I will show how acme analytics turns raw sales data into a weekly report');
    // presenter skips "First we open the dashboard..." and continues with the revenue chart
    speak(f, 'the revenue chart updates every five minutes from the connected sources');
    expect(f.position).toBe(idxOf(f, 'sources'));
  });

  it('follows the presenter going back to re-read, only with clear evidence', () => {
    const f = new Follower(SCRIPT);
    speak(f, 'welcome everyone today I will show how acme analytics turns raw sales data into a weekly report first we open the dashboard and pick the last seven days the revenue chart updates every five minutes');
    const ahead = f.position;
    speak(f, 'first we open the dashboard and pick the last seven days');
    expect(f.position).toBe(idxOf(f, 'days'));
    expect(f.position).toBeLessThan(ahead);
  });

  it('builds a vocabulary for the recogniser without numbers or duplicates', () => {
    const f = new Follower('Open TK-1001 and open the task');
    expect(f.vocabulary().sort()).toEqual(['and', 'open', 'task', 'the', 'tk']);
  });
});

import { SpeechGate } from '../src/lib/voice/gate';

describe('SpeechGate (pause when silent)', () => {
  // simulate 50 ms frames
  const run = (g: SpeechGate, level: number, ms: number, t0: number) => {
    let t = t0, s = g.speaking;
    for (; t < t0 + ms; t += 50) s = g.feed(level, t);
    return { t, s };
  };
  it('learns background noise and detects speech above it', () => {
    const g = new SpeechGate();
    let { t } = run(g, 0.004, 2000, 0);            // quiet room
    expect(g.speaking).toBe(false);
    ({ t } = run(g, 0.05, 400, t));                 // talking
    expect(g.speaking).toBe(true);
    ({ t } = run(g, 0.004, 500, t));                // short gap between words: still speaking
    expect(g.speaking).toBe(true);
    run(g, 0.004, 1200, t);                         // real pause
    expect(g.speaking).toBe(false);
  });
  it('ignores a click or cough shorter than the attack time', () => {
    const g = new SpeechGate();
    let { t } = run(g, 0.004, 1000, 0);
    ({ t } = run(g, 0.2, 50, t));
    run(g, 0.004, 100, t);
    expect(g.speaking).toBe(false);
  });
  it('adapts to a noisy room (fan, air-con) so noise is not mistaken for speech', () => {
    const g = new SpeechGate();
    run(g, 0.03, 4000, 0);                          // constant fan noise
    expect(g.speaking).toBe(false);
    expect(g.floor).toBeGreaterThan(0.02);
  });
});
