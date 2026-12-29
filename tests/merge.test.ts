import { describe, expect, it } from 'vitest';
import { mergeSections } from '../src/lib/merge';
import { blankSection, type Section } from '../src/model';

const sec = (title: string, over: Partial<Section> = {}): Section => ({ ...blankSection(title), ...over });
const full = (n: string): Section => sec(`Title ${n}`, {
  script: `<p>script ${n}</p>`, actions: `<p>actions ${n}</p>`, points: `<p>points ${n}</p>`,
  reminders: `<p>reminders ${n}</p>`, transition: `<p>transition ${n}</p>`,
});

describe('merging two sections', () => {
  it('keeps every field of both', () => {
    const all = JSON.stringify(mergeSections(full('one'), full('two')));
    for (const field of ['Title', 'script', 'actions', 'points', 'reminders', 'transition']) {
      for (const n of ['one', 'two']) expect(all).toContain(`${field} ${n}`);
    }
  });
  it('puts the first transition where it is said: before the second section', () => {
    const m = mergeSections(full('one'), full('two'));
    expect(m.script).toBe('<p>script one</p><p>transition one</p><h2>Title two</h2><p>script two</p>');
    expect(m.transition).toBe('<p>transition two</p>');
  });
  it('does not leave the first transition at the end when the second section has none', () => {
    const m = mergeSections(full('one'), { ...full('two'), transition: '' });
    expect(m.script).toContain('<p>transition one</p><h2>');
    expect(m.transition).toBe('');
  });
  it('keeps the title of a second section that has notes but no script', () => {
    const m = mergeSections(full('one'), sec('Q & A', { actions: '<p>open the slides</p>' }));
    expect(m.script).toBe('<p>script one</p><p>transition one</p><h2>Q &amp; A</h2>');
    expect(m.actions).toBe('<p>actions one</p><p>open the slides</p>');
  });
  it('leaves the script empty when neither has one, because the teleprompter then shows the key points', () => {
    const m = mergeSections(sec('Costs', { points: '<p>rent is up</p>', transition: '<p>now people</p>' }), sec('Hiring', { points: '<p>two roles</p>', script: '<p></p>' }));
    expect(m.script).toBe('');
    expect(m.points).toBe('<p>rent is up</p><p>now people</p><h2>Hiring</h2><p>two roles</p>');
  });
  it('uses the script when there are no key points either', () => {
    const m = mergeSections(sec('A', { transition: '<p>next</p>' }), sec('B', { actions: '<p>click</p>' }));
    expect([m.script, m.points]).toEqual(['<p>next</p><h2>B</h2>', '']);
  });
  it('keeps the transition at the end when a reference section is merged in, which the talk skips', () => {
    const m = mergeSections(full('one'), { ...full('two'), kind: 'reference' });
    expect(m.script).toBe('<p>script one</p><h2>Title two</h2><p>script two</p>');
    expect(m.transition).toBe('<p>transition two</p><p>transition one</p>');
  });
  it('adds nothing for an empty transition or title', () => {
    expect(mergeSections(sec('A', { script: '<p>a</p>', transition: '<p><br></p>' }), sec(' ', { script: '<p>b</p>' })).script)
      .toBe('<p>a</p><p>b</p>');
  });
  it('adds up the planned minutes and joins the pages', () => {
    const m = mergeSections(sec('A', { minutes: 2, pages: [3, 1] }), sec('B', { minutes: 1.5, pages: [3, 4] }));
    expect([m.minutes, m.pages]).toEqual([3.5, [1, 3, 4]]);
    expect(mergeSections(sec('A'), sec('B')).minutes).toBeUndefined();
  });
});
