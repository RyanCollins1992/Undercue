import { describe, expect, it } from 'vitest';
import { blocksOf, findAnswers, linesIn } from '../src/lib/answers';
import { blankSection, type Section } from '../src/model';

const ref = (title: string, script: string, over: Partial<Section> = {}): Section => ({ ...blankSection(title, 'reference'), script, ...over });
const faq = ref('Questions and answers', '<h2>How much does it cost?</h2><p>Nothing. It is free.</p><h2>Does it work offline?</h2><p>Yes, with no internet at all. That includes the café Wi-Fi.</p>');
const prices = ref('Price list', '<ul><li>Small tent: 40 euro</li><li>Large tent: 90 euro</li></ul>', { points: '<p>Members pay half</p>' });
const refs = [faq, prices];
const found = (q: string) => findAnswers(refs, q).map(a => [a.section, a.text]);

describe('splitting a section into lines', () => {
  it('gives each paragraph, heading and list item, as they read on screen', () => {
    expect(blocksOf(ref('T', '<h3>Click <b>Next</b></h3><p>one&nbsp;&amp;<br>two</p><ul><li>three</li></ul>', { reminders: '<p>four</p>' })))
      .toEqual(['four', 'Click Next', 'one & two', 'three']);
  });
  it('accepts plain text, and skips empty lines', () => {
    expect(blocksOf(ref('T', 'just words'))).toEqual(['just words']);
    expect(blocksOf(ref('T', '<p></p><p> </p>'))).toEqual([]);
  });
  it('reads the page the same way, so the chosen line can be found there', () => {
    type N = { nodeType: number; nodeName: string; data?: string; childNodes: N[] };
    const t = (data: string): N => ({ nodeType: 3, nodeName: '#text', data, childNodes: [] });
    const el = (nodeName: string, ...childNodes: N[]): N => ({ nodeType: 1, nodeName, childNodes });
    const p = el('P', t('one'), el('BR'), t('two'));
    const nested = el('P', t('three'));
    const item = el('LI', t('four '), el('B', t('five')), el('UL', el('LI', t('six'))));
    const root = el('DIV', p, el('UL', el('LI', nested), item));
    const lines = linesIn(root as unknown as Element);
    expect(lines.map(l => l.text)).toEqual(['one two', 'three', 'four five', 'six']);
    expect(lines.slice(0, 3).map(l => l.el)).toEqual([p, nested, item]);
    expect(blocksOf(ref('T', '<p>one<br>two</p><ul><li><p>three</p></li><li>four <b>five</b><ul><li>six</li></ul></li></ul>'))).toEqual(lines.map(l => l.text));
  });
  it('stays quick on a damaged script', () => {
    const t = performance.now();
    for (const bad of ['<', '<p>', '&', '</p']) findAnswers([ref('T', bad.repeat(200_000))], 'word');
    expect(performance.now() - t).toBeLessThan(2000);
  });
});

describe('finding an answer', () => {
  it('lists every reference section before anything is typed', () => {
    expect(found('')).toEqual([[0, null], [1, null]]);
    expect(found('   ')).toEqual([[0, null], [1, null]]);
  });
  it('finds the line, from the start of a word, whatever the capitals', () => {
    expect(found('OFF')[0]).toEqual([0, 'Does it work offline?']);
    expect(found('line')).toEqual([]);
  });
  it('ignores accents and punctuation', () => {
    expect(found('cafe')[0][1]).toContain('café');
    expect(found('wi-fi')[0][1]).toContain('Wi-Fi');
    expect(found('cost?')[0]).toEqual([0, 'How much does it cost?']);
  });
  it('needs every word, in any order, in the line or its section title', () => {
    expect(found('tent large')).toEqual([[1, 'Large tent: 90 euro']]);
    expect(found('price small')).toEqual([[1, 'Small tent: 40 euro']]);
    expect(found('large banana')).toEqual([]);
  });
  it('still finds a section whose words are spread over several lines', () => {
    expect(found('free internet')).toEqual([[0, 'Nothing. It is free.']]);
  });
  it('puts a title match first, then questions', () => {
    expect(found('price')[0]).toEqual([1, null]);
    const both = [ref('A', '<p>We ship by post.</p><p>Do you ship abroad?</p>')];
    expect(findAnswers(both, 'ship').map(a => a.text)).toEqual(['Do you ship abroad?', 'We ship by post.']);
  });
  it('tells apart two lines with the same words', () => {
    const twice = [ref('A', '<h2>Tent?</h2><p>Yes, included.</p><h2>Stove?</h2><p>Yes, included.</p>')];
    expect(findAnswers(twice, 'included').map(a => [a.text, a.nth])).toEqual([['Yes, included.', 0], ['Yes, included.', 1]]);
  });
  it('finds words with an apostrophe, typed with or without it', () => {
    const r = [ref('A', "<p>We don’t ship l'eau</p>")];
    for (const q of ['dont', "don't", 'don’t', 'eau']) expect(findAnswers(r, q), q).toHaveLength(1);
  });
  it('looks in every field the teleprompter shows', () => {
    expect(found('members')).toEqual([[1, 'Members pay half']]);
  });
  it('shows at most eight', () => {
    expect(findAnswers([ref('A', '<p>same word</p>'.repeat(30))], 'word')).toHaveLength(8);
  });
});
