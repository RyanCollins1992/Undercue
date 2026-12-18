import { describe, expect, it } from 'vitest';
import { keywordsOf, promptOf } from '../src/lib/condense';
import { placeRect } from '../src/lib/placement';

const PARAS = [
  "So, now let's open PolicyCenter and create a new submission for Acme Logistics. You'll see the account summary load on the right.",
  'The underwriting rules flag anything over 250,000 euro, which saves the team about 40% of manual review time.',
  'Explain that the integration with Guidewire Cloud runs every 15 minutes, so the quote reflects the latest broker data.',
  'Thank you all for joining today.',
  'Here we can see that the renewal is approved automatically when the risk score is low, and the broker gets an email straight away without anyone having to chase it.',
];

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9%' ]+/g, ' ').split(/\s+/).filter(Boolean);
const isSubsequence = (small: string[], big: string[]) => { let i = 0; for (const w of big) if (w === small[i]) i++; return i === small.length; };

describe('smart prompts', () => {
  it('only uses words from the paragraph, in order', () => {
    for (const p of PARAS) {
      const out = promptOf(p).replace(/…$/, '');
      expect(isSubsequence(norm(out), norm(p))).toBe(true);
    }
  });
  it('drops leading filler and keeps the first sentence', () => {
    expect(promptOf(PARAS[0])).toBe('Open PolicyCenter and create a new submission for Acme Logistics.');
  });
  it('cuts long sentences at a natural pause', () => {
    const p = promptOf(PARAS[4]);
    expect(p.endsWith('…')).toBe(true);
    expect(p.split(/\s+/).length).toBeLessThanOrEqual(14);
  });
  it('keeps short paragraphs whole', () => {
    expect(promptOf(PARAS[3])).toBe('Thank you all for joining today.');
  });
});

describe('keywords', () => {
  it('every keyword appears in the paragraph', () => {
    for (const p of PARAS) for (const k of keywordsOf(p)) expect(p).toContain(k);
  });
  it('keeps names and numbers, in script order, at most four', () => {
    const k = keywordsOf(PARAS[1]);
    expect(k.length).toBeLessThanOrEqual(4);
    expect(k).toContain('250,000');
    expect(k.some(x => x.startsWith('40%'))).toBe(true);
    const k2 = keywordsOf(PARAS[2]);
    expect(k2).toContain('Guidewire Cloud');
    expect(k2.some(x => x.startsWith('15 minutes'))).toBe(true);
    expect(k2.indexOf('Guidewire Cloud')).toBeLessThan(k2.findIndex(x => x.startsWith('15')));
  });
  it('returns nothing for empty text', () => {
    expect(keywordsOf('   ')).toEqual([]);
    expect(promptOf('')).toBe('');
  });
});

describe('meeting placement', () => {
  const mon = { x: 0, y: 0, w: 2880, h: 1800, scale: 2 };
  it('centres under a top webcam', () => {
    const r = placeRect('top-center', mon, { w: 560, h: 230 });
    expect(r).toEqual({ x: 880, y: 20, w: 1120, h: 460 });
  });
  it('left / right presets stay on the monitor', () => {
    const l = placeRect('top-left', mon, { w: 560, h: 230 });
    const r = placeRect('top-right', mon, { w: 560, h: 230 });
    expect(l.x).toBeGreaterThan(0);
    expect(r.x + r.w).toBeLessThan(mon.w);
  });
  it('works on a second monitor to the left and shrinks to fit small screens', () => {
    const r = placeRect('top-center', { x: -1280, y: 200, w: 1280, h: 720, scale: 1 }, { w: 2000, h: 900 });
    expect(r.x).toBeGreaterThanOrEqual(-1280);
    expect(r.x + r.w).toBeLessThanOrEqual(0);
    expect(r.h).toBeLessThanOrEqual(432);
    expect(r.y).toBe(210);
  });
});
