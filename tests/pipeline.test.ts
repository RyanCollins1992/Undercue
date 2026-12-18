import { describe, expect, it } from 'vitest';
import { importFile } from './helpers';
import { parseHeading, kindForTitle } from '../src/lib/pdf/script';
import { runSections } from '../src/model';

const strip = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('three-section narrative PDF', async () => {
  const { demo } = await importFile('tests/fixtures/three-sections.pdf');
  it('finds exactly three sections in order', () => {
    expect(demo.sections.map(s => s.title)).toEqual(['Introduction', 'Live dashboard', 'Wrap-up']);
    expect(demo.sections.map(s => s.kind)).toEqual(['intro', 'main', 'conclusion']);
  });
  it('uses the document title as the name', () => expect(demo.name).toBe('Acme Analytics Product Tour'));
  it('separates actions, script, reminders and transitions', () => {
    const [intro, dash] = demo.sections;
    expect(strip(intro.script)).toContain('Welcome everyone');
    expect(strip(intro.reminders)).toContain('Remember to mention');
    expect(strip(dash.actions)).toContain('Open the Dashboard tab');
    expect(strip(dash.actions)).toContain('Click Export');
    expect(strip(dash.points)).toContain('Revenue by region');
    expect(strip(dash.transition)).toContain("Next, let's look");
    expect(strip(dash.script)).toContain('updates every five minutes');
  });
  it('rewrites "Explain that…" into speakable wording without adding facts', () => {
    expect(strip(demo.sections[2].script)).toContain('Scheduled reports are emailed every Monday at 9am.');
    expect(demo.sections[2].script).not.toMatch(/Explain that/);
  });
  it('flags unconfirmed content', () => {
    expect(demo.sections[2].flags.some(f => /unconfirmed/.test(f.message))).toBe(true);
  });
});

describe('seven-step PDF with same-size bold headings and an image', async () => {
  const { demo } = await importFile('tests/fixtures/seven-steps.pdf');
  it('adapts to seven sections', () => {
    expect(demo.sections).toHaveLength(7);
    expect(demo.sections[6].title).toBe('Step 7: Screen 7');
  });
  it('treats "Say:" as speaking script and strips quotes', () => {
    expect(strip(demo.sections[0].script).trim()).toBe('On screen 1 the user completes part 1 of onboarding.');
    expect(strip(demo.sections[0].actions)).toContain('Click Continue');
  });
  it('flags the image once and keeps figure references', () => {
    const imageFlags = demo.sections.flatMap(s => s.flags).filter(f => /image/.test(f.message));
    expect(imageFlags).toHaveLength(1);
    expect(strip(demo.sections[2].reminders)).toContain('Refer to Figure 1');
  });
});

describe('PDF without headings', async () => {
  const { demo, st } = await importFile('tests/fixtures/no-headings.pdf');
  it('falls back to one section per page and says so', () => {
    expect(st.method).toBe('pages');
    expect(demo.sections).toHaveLength(2);
    expect(demo.notes.some(n => /No clear section headings/.test(n.message))).toBe(true);
  });
  it('does not mistake repeated body lines for page headers', () => {
    expect(strip(demo.sections[0].script)).toContain('Plain line 1 on page 1');
  });
});

describe('scanned PDF without OCR', async () => {
  const { demo, ex } = await importFile('tests/fixtures/scanned.pdf');
  it('reports unreadable pages instead of inventing content', () => {
    expect(ex.unreadablePages).toEqual([1]);
    expect(demo.notes.some(n => /No readable text on page 1/.test(n.message))).toBe(true);
  });
});

describe('heading parsing', () => {
  it('extracts durations, optional flags and trailing instructions', () => {
    expect(parseHeading('Part 4. Drafting and validation (about 2 minutes). Press Reset conversation first'))
      .toEqual({ title: 'Part 4. Drafting and validation', minutes: 2, suffix: 'Press Reset conversation first', optional: false });
    expect(parseHeading('Optional recovery (30 seconds)').minutes).toBe(0.5);
    expect(parseHeading('Part 6. Optional: a release without a field (about 1 minute)').optional).toBe(true);
  });
  it('classifies section kinds', () => {
    expect(kindForTitle('Opening')).toBe('intro');
    expect(kindForTitle('Part 2. The release rule')).toBe('main');
    expect(kindForTitle('Closing')).toBe('conclusion');
    expect(kindForTitle('Cheat sheet')).toBe('reference');
    expect(kindForTitle('Tough questions (asked in other demos)')).toBe('reference');
  });
});

describe('repeat imports', () => {
  it('produce identical structure (deterministic) with fresh ids', async () => {
    const a = (await importFile('tests/fixtures/three-sections.pdf')).demo;
    const b = (await importFile('tests/fixtures/three-sections.pdf')).demo;
    expect(a.id).not.toBe(b.id);
    const shape = (d: typeof a) => d.sections.map(s => [s.title, s.kind, s.script, s.actions, s.points, s.reminders, s.transition]);
    expect(shape(a)).toEqual(shape(b));
    expect(runSections(a)).toHaveLength(3);
  });
});
