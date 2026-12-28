import { readFileSync } from 'node:fs';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { importPptx } from '../src/lib/office/pptx';
import { canImport, sourceKind } from '../src/lib/source';
import { validateDemo, type Demo } from '../src/model';

const fixture = (name: string) => new Uint8Array(readFileSync(`tests/fixtures/${name}`));
const plain = (html: string) => html.replace(/<\/(p|li|h3)>/g, '\n').replace(/<[^>]+>/g, '').replace(/\n+/g, '\n').trim();
const lines = (html: string) => plain(html).split('\n');
const flags = (d: Demo) => [...d.notes, ...d.sections.flatMap(s => s.flags)].map(f => f.message).join('\n');

const rel = (id: string, kind: string, target: string, more = '') => `<Relationship Id="${id}" Type="http://x/relationships/${kind}" Target="${target}"${more}/>`;
const rels = (...list: string[]) => `<Relationships>${list.join('')}</Relationships>`;
const p = (text: string, props = '') => `<a:p><a:pPr>${props}</a:pPr>${text.startsWith('<') ? text : `<a:r><a:rPr/><a:t>${text}</a:t></a:r>`}</a:p>`;
const shape = (ph: string, body: string, name = '') => `<p:sp><p:nvSpPr><p:cNvPr id="1"${name}/><p:nvPr>${ph && `<p:ph type="${ph}"/>`}</p:nvPr></p:nvSpPr><p:txBody>${body}</p:txBody></p:sp>`;
interface Slide { xml: string; notes?: string; show?: string }
/** A presentation with these slides, in this order. */
const file = (slides: Slide[], more: Record<string, string> = {}) => {
  const parts: Record<string, string> = {
    '_rels/.rels': rels(rel('1', 'officeDocument', 'ppt/presentation.xml')),
    'ppt/presentation.xml': `<p:presentation><p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${i}" r:id="r${i}"/>`).join('')}</p:sldIdLst></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': rels(...slides.map((_, i) => rel(`r${i}`, 'slide', `slides/s${i}.xml`))),
  };
  slides.forEach((s, i) => {
    parts[`ppt/slides/s${i}.xml`] = `<p:sld${s.show ?? ''}><p:cSld><p:spTree>${s.xml}</p:spTree></p:cSld></p:sld>`;
    if (s.notes === undefined) return;
    parts[`ppt/slides/_rels/s${i}.xml.rels`] = rels(rel('1', 'notesSlide', `../notesSlides/n${i}.xml`));
    parts[`ppt/notesSlides/n${i}.xml`] = `<p:notes><p:cSld><p:spTree>${s.notes}</p:spTree></p:cSld></p:notes>`;
  });
  return zipSync(Object.fromEntries(Object.entries({ ...parts, ...more }).map(([k, v]) => [k, strToU8(v)])));
};
const deck = (slides: Slide[], more?: Record<string, string>) => importPptx(file(slides, more), 'my-talk.pptx');
const one = (xml: string, notes = '') => deck([{ xml, notes: notes && shape('body', notes) }]).sections[0];

describe('a presentation made with PowerPoint’s own layouts', () => {
  const d = importPptx(fixture('slides.pptx'), 'bees.pptx');
  it('makes a section from each slide, in the order they are shown', () => {
    expect(d.name).toBe('Keeping Bees at Home');
    expect(d.sections.map(s => s.title)).toEqual(['Keeping Bees at Home', 'Why bees?', 'What bees need', 'Costs', 'Spare slide']);
    expect(d.sections.map(s => s.pages)).toEqual([[1], [2], [3], [4], [5]]);
    expect(d.source).toMatchObject({ kind: 'powerpoint', fileName: 'bees.pptx', pageCount: 5 });
  });
  it('puts speaker notes in the script and slide text in the key points', () => {
    const [first, why, need] = d.sections;
    expect(first.script).toBe('<p>Hello and welcome.</p><p>I have kept bees for ten years.</p>');
    expect(plain(first.points)).toBe('A talk for beginners');
    expect(plain(why.script)).toBe('They feed us all.');
    expect(need.script).toBe('<p>Open your hearts to them. <strong>Never rush.</strong></p>');
    expect(lines(need.points)).toEqual(['Water', 'Space &amp; a quiet corner']);
    expect(flags(d)).not.toMatch(/on page/);
    for (const s of d.sections) expect(s.actions + s.reminders + s.transition).toBe('');
  });
  it('keeps tables, and mentions images, hidden slides and slides without notes', () => {
    const [, , , costs, spare] = d.sections;
    expect(lines(costs.points)).toEqual(['Item: Hive — Price: £150', 'Item: Suit — Price: £60']);
    const about = (s: Demo['sections'][0]) => s.flags.map(f => f.message).join('\n');
    expect(about(costs)).toMatch(/An image was left out/);
    expect(about(costs)).toMatch(/no speaker notes/);
    expect(about(spare)).toMatch(/hidden/);
    expect(spare.optional).toBe(true);
    expect(about(d.sections[1])).toBe('');
  });
  it('gives the same script every time, and the saved script opens again', () => {
    const same = (x: Demo) => x.sections.map(s => [s.title, s.script, s.points]);
    expect(same(importPptx(fixture('slides.pptx'), 'bees.pptx'))).toEqual(same(d));
    expect(validateDemo(JSON.parse(JSON.stringify(d)))).toEqual(JSON.parse(JSON.stringify(d)));
  });
});

describe('speaker notes', () => {
  it('stay as written, even with labels, orders to the audience and lists', () => {
    const s = one(shape('title', p('T')), p('Say: hello') + p('Click go.') + p('') + p('Remember this.') + p('point', '<a:buChar char="-"/>') + p('first', '<a:buAutoNum type="arabicPeriod"/>'));
    expect(s.script).toBe('<p>Say: hello</p><p>Click go.</p><p>Remember this.</p><ul><li><p>point</p></li></ul><p>1. first</p>');
  });
  it('line breaks start a new line, and split words are joined', () => {
    const s = one(shape('title', p('T')), p('<a:r><a:t>He</a:t></a:r><a:r><a:rPr b="1"/><a:t>llo</a:t></a:r><a:r><a:rPr b="0" i="1"/><a:t> you</a:t></a:r><a:br/><a:r><a:t>there</a:t></a:r>'));
    expect(s.script).toBe('<p>He<strong>llo</strong> <em>you</em></p><p>there</p>');
  });
  it('page furniture on the notes page is not speech', () => {
    const d = deck([{ xml: shape('title', p('T')), notes: ['sldImg', 'hdr', 'dt', 'ftr', 'sldNum'].map(t => shape(t, p(`x${t}`))).join('') + shape('body', p('words')) + shape('', p('extra')) }]);
    expect(lines(d.sections[0].script)).toEqual(['words', 'extra']);
  });
  it('are found through the slide, not by file name', () => {
    const d = deck([{ xml: shape('title', p('A')), notes: shape('body', p('for A')) }, { xml: shape('title', p('B')), notes: shape('body', p('for B')) }], {
      'ppt/slides/_rels/s0.xml.rels': rels(rel('1', 'notesSlide', '/ppt/notesSlides/n1.xml')), 'ppt/slides/_rels/s1.xml.rels': rels(rel('1', 'notesSlide', '../notesSlides/n0.xml')),
    });
    expect(d.sections.map(s => plain(s.script))).toEqual(['for B', 'for A']);
  });
  it('when no slide has any, it is said once', () => {
    const d = deck([{ xml: shape('title', p('A')) }, { xml: shape('title', p('B')), notes: shape('body', p('')) }]);
    expect(flags(d).match(/speaker notes/g)).toHaveLength(1);
  });
  it('an unconfirmed detail is flagged', () => {
    expect(flags(deck([{ xml: shape('title', p('A')) + shape('', p('Price TBC')) }]))).toMatch(/unconfirmed: “Price TBC”/);
  });
});

describe('slides', () => {
  it('without a title are numbered, and a planned time is read from a title', () => {
    const d = deck([{ xml: shape('', p('words')) }, { xml: shape('title', p('Bees (2 minutes)')) }]);
    expect(d.sections.map(s => [s.title, s.minutes])).toEqual([['Slide 1', undefined], ['Bees', 2]]);
    expect(d.name).toBe('my talk');
  });
  it('all stay in the run-through, whatever their title is', () => {
    expect(deck(['Why bees?', 'Checklist', 'Contents', 'FAQ'].map(t => ({ xml: shape('title', p(t)) }))).sections.map(s => s.kind)).toEqual(['main', 'main', 'main', 'main']);
  });
  it('a title keeps all its words, and only a time at its end is a planned time', () => {
    const titled = (t: string) => { const s = one(shape('title', p(t))); return [s.title, s.minutes, s.optional, s.reminders]; };
    for (const t of ['Growth (10 m users)', 'Revenue (12m)', 'Exposure (20 minutes of sun)', 'Sprint (100 m) results', 'Break (5 minutes) then questions', '(5 minutes)', 'Optional chaining']) expect(titled(t)).toEqual([t, undefined, undefined, '']);
    expect(titled('Run (10 m) again (about 90 seconds)')).toEqual(['Run (10 m) again', 1.5, undefined, '']);
    expect(titled('Demo (2-3 mins)')).toEqual(['Demo', 3, undefined, '']);
  });
  it('the script is named after a title slide only if it comes first', () => {
    expect(deck([{ xml: shape('title', p('A')) }, { xml: shape('ctrTitle', p('B')) }]).name).toBe('my talk');
    expect(deck([{ xml: shape('title', p('A')), show: ' show="false"' }]).sections[0].optional).toBe(true);
  });
  it('a title on two lines is one title', () => {
    expect(one(shape('ctrTitle', p('<a:r><a:t>Bees</a:t></a:r><a:br/><a:r><a:t>at home</a:t></a:r>') + p('today'))).title).toBe('Bees at home today');
  });
  it('footers, dates and slide numbers are not key points; grouped shapes are', () => {
    const s = one(shape('title', p('T')) + `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="3"/></p:nvGrpSpPr>${shape('', p('grouped'))}</p:grpSp>` + shape('ftr', p('foot')) + shape('sldNum', p('<a:fld type="slidenum"><a:t>4</a:t></a:fld>')) + shape('dt', p('May')) + shape('', p('<a:r><a:t>page </a:t></a:r><a:fld type="slidenum"><a:t>4</a:t></a:fld>')));
    expect(lines(s.points)).toEqual(['grouped', 'page']);
  });
  it('numbered lists have their numbers', () => {
    const n = (t: string, type: string, more = '', lvl = 0) => `<a:p><a:pPr lvl="${lvl}"><a:buAutoNum type="${type}"${more}/></a:pPr><a:r><a:t>${t}</a:t></a:r></a:p>`;
    expect(lines(one(shape('', n('a', 'arabicPeriod') + n('b', 'alphaLcParenR', '', 1) + n('c', 'alphaLcParenR', '', 1) + n('d', 'arabicPeriod') + n('e', 'alphaLcParenR', '', 1) + p('gap') + n('f', 'romanUcParenBoth', ' startAt="4"'))).points)).toEqual(['1. a', 'a) b', 'b) c', '2. d', 'a) e', 'gap', '(IV) f']);
    expect(lines(one(shape('', n('a', 'arabicPeriod') + n('b', 'arabicPeriod', ' startAt="10"') + n('c', 'arabicPeriod', ' startAt="10"'))).points)).toEqual(['1. a', '10. b', '11. c']);
    // a date has settings of its own, which are not the paragraph's
    const dated = '<a:p><a:pPr lvl="1"><a:buAutoNum type="arabicPeriod"/></a:pPr><a:r><a:t>b </a:t></a:r><a:fld type="datetime1"><a:rPr/><a:pPr/><a:t>May</a:t></a:fld></a:p>';
    expect(lines(one(shape('', n('a', 'arabicPeriod') + dated + n('c', 'arabicPeriod', '', 1) + n('d', 'arabicPeriod'))).points)).toEqual(['1. a', '1. b May', '2. c', '2. d']);
  });
  it('a table keeps every heading, and is never sorted into a plan', () => {
    const tc = (t: string, more = '') => `<a:tc${more}><a:txBody>${p(t)}</a:txBody></a:tc>`;
    const table = (first: string, ...rows: string[]) => `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="9"/></p:nvGraphicFramePr><a:tbl><a:tblPr${first}/>${rows.map(r => `<a:tr>${r}</a:tr>`).join('')}</a:tbl></p:graphicFrame>`;
    const s = one(table(' firstRow="1"', tc('Do') + tc('Say'), tc('Click') + tc('Hello')), p('My words'));
    expect([plain(s.script), plain(s.points), s.actions]).toEqual(['My words', 'Do: Click — Say: Hello', '']);
    expect(lines(one(table('', tc('A') + tc('B'), tc('both', ' gridSpan="2"') + tc('', ' hMerge="1"'))).points)).toEqual(['A — B', 'both']);
    expect(lines(one(table('', tc('A') + tc('B')) + shape('', p('after the table'))).points)).toEqual(['A — B', 'after the table']);
    const numbered = '<a:tc><a:txBody>' + p('x', '<a:buAutoNum type="arabicPeriod"/>') + p('y', '<a:buAutoNum type="arabicPeriod"/>') + '</a:txBody></a:tc>';
    expect(lines(one(table('', numbered + tc('B'))).points)).toEqual(['1. x 2. y — B']);
    const empty = deck([{ xml: table('', tc('') + tc('')) + table(' firstRow="1"', tc('A') + tc('B')).replace('id="9"', 'id="9" hidden="1"') }]);
    expect(empty.sections[0].points).toBe('');
    expect(flags(empty)).not.toMatch(/table/);
    const wide = one(table('', Array.from({ length: 120 }, (_, i) => tc(`c${i}`)).join(''))).points;
    for (let i = 0; i < 120; i++) expect(wide).toMatch(new RegExp(`\\bc${i}\\b`));
  });
  it('pictures, charts and diagrams are counted once each, and never fetched', () => {
    const pic = '<p:pic><p:nvPicPr><p:cNvPr id="2"/></p:nvPicPr><p:blipFill><a:blip r:link="r9"/></p:blipFill></p:pic>';
    const frame = (x: string) => `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="2"/></p:nvGraphicFramePr>${x}</p:graphicFrame>`;
    const d = deck([{ xml: pic + frame('<c:chart r:id="r1"/>') + frame('<dgm:relIds r:dm="r2"/>') + frame(`<p:oleObj>${pic}</p:oleObj>`) }], { 'ppt/slides/_rels/s0.xml.rels': rels(rel('r9', 'image', 'https://example.com/spy.png', ' TargetMode="External"')) });
    expect(flags(d)).toMatch(/4 images were left out/);
    expect(JSON.stringify(d)).not.toContain('example.com');
    const fill = '<p:sp><p:spPr><a:blipFill><a:blip r:embed="r3"/></a:blipFill></p:spPr></p:sp>';
    expect(flags(deck([{ xml: fill + '<p:contentPart r:id="r4"/>' + shape('', p('x', '<a:buBlip><a:blip r:embed="r5"/></a:buBlip>')) }]))).toMatch(/2 images were left out/);
    expect(flags(deck([{ xml: pic.replace('id="2"', 'id="2" hidden="1"') + shape('', p('x')) }]))).not.toMatch(/image/);
  });
  it('hidden shapes and equations are left out, and it says so', () => {
    const d = deck([{ xml: shape('', p('seen')) + shape('', p('secret'), ' hidden="1"') + `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="3" hidden="1"/></p:nvGrpSpPr>${shape('', p('also secret'))}</p:grpSp>` + shape('', p('<mc:AlternateContent><mc:Choice><a14:m><m:oMath><m:r><m:t>x</m:t></m:r></m:oMath></a14:m></mc:Choice><mc:Fallback><a:r><a:t>pic</a:t></a:r></mc:Fallback></mc:AlternateContent>')) }]);
    expect(lines(d.sections[0].points)).toEqual(['seen']);
    expect(flags(d)).toMatch(/left out: hidden text, equations/);
  });
  it('HTML in a slide is shown as text', () => {
    expect(one(shape('', p('&lt;script&gt;x&lt;/script&gt;'))).points).toContain('&lt;script&gt;');
  });
});

describe('files that are not what they should be', () => {
  it('a presentation is known by its name and its contents', () => {
    expect(canImport('a.PPTX')).toBe(true);
    expect(sourceKind('a.PPTX', fixture('slides.pptx'))).toBe('powerpoint');
    expect(() => sourceKind('a.pptx', strToU8('hello'))).toThrow(/does not look like a PowerPoint/);
    expect(() => sourceKind('a.pptx', new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]))).toThrow(/password/);
    expect(() => sourceKind('a.ppt', new Uint8Array([0xd0, 0xcf]))).toThrow(/save it as \.pptx/i);
  });
  it('refuses another kind of file, a damaged one, and one with no slides', () => {
    expect(() => importPptx(fixture('talk.docx'), 'a.pptx')).toThrow(/not a PowerPoint/);
    expect(() => importPptx(zipSync({ 'a.txt': strToU8('hi') }), 'a.pptx')).toThrow(/not a PowerPoint/);
    expect(() => importPptx(fixture('slides.pptx').slice(0, 9000), 'a.pptx')).toThrow(/damaged/);
    expect(() => deck([])).toThrow(/no slides/);
    expect(() => deck([{ xml: '' }], { 'ppt/_rels/presentation.xml.rels': rels() })).toThrow(/damaged/);
    expect(() => deck([{ xml: '<p:sp>' }])).toThrow(/damaged/);
    expect(() => deck([{ xml: '' }], { 'ppt/slides/s0.xml': '<!DOCTYPE x [<!ENTITY a "a">]><p:sld/>' })).toThrow(/damaged/);
  });
  it('many slides that are each just small enough are still refused together', () => {
    const big = `<!--${' '.repeat(15_000_000)}-->`;
    expect(() => deck(Array(6).fill({ xml: big }))).toThrow(/too large/);
  }, 30_000);
  it('a list level that makes no sense is read as a list', () => {
    for (const lvl of ['-5', '4000000000', 'x', '1.5']) expect(lines(one(shape('', `<a:p><a:pPr lvl="${lvl}"><a:buAutoNum type="arabicPeriod"/></a:pPr><a:r><a:t>a</a:t></a:r></a:p><a:p><a:pPr lvl="${lvl}"/><a:r><a:t>b</a:t></a:r></a:p>`)).points), lvl).toEqual(['1. a', 'b']);
  });
  it('a notes page belongs to one slide', () => {
    const slide = { xml: shape('title', p('A')), notes: shape('body', p('words')) };
    expect(() => deck([slide, slide], { 'ppt/slides/_rels/s1.xml.rels': rels(rel('1', 'notesSlide', '../notesSlides/n0.xml')) })).toThrow(/damaged/);
  });
  it('one slide listed many times is read once', () => {
    const d = deck([{ xml: shape('title', p('A')) }], { 'ppt/presentation.xml': `<p:presentation><p:sldIdLst>${'<p:sldId r:id="r0"/>'.repeat(50_000)}</p:sldIdLst></p:presentation>` });
    expect(d.sections).toHaveLength(1);
  });
  it('large and deeply nested slides do not hang', () => {
    const n = 40_000, text = p('Hello there.');
    for (const xml of [
      '<p:grpSp>'.repeat(n) + shape('', text) + '</p:grpSp>'.repeat(n), shape('', text.repeat(n)), shape('', text).repeat(n), shape('title', text.repeat(n)),
      `<p:graphicFrame><a:tbl><a:tr>${`<a:tc>${text}</a:tc>`.repeat(2000)}</a:tr>${`<a:tr><a:tc>${text}</a:tc></a:tr>`.repeat(n / 4)}</a:tbl></p:graphicFrame>`,
      shape('', `<a:p>${'<a:r><a:t>a</a:t></a:r><a:br/>'.repeat(n)}</a:p>`), shape('', p(`a${' '.repeat(1_000_000)}b`)), `<p:graphicFrame><a:tbl><a:tblPr firstRow="1"/><a:tr>${`<a:tc>${p('h')}</a:tc>`.repeat(n)}</a:tr>${'<a:tr/>'.repeat(n * 2)}</a:tbl></p:graphicFrame>`,
      `<a:tbl><a:tr><a:tc><a:p>${'<a:r><a:rPr b="1"/><a:t>a</a:t></a:r><a:r><a:t>b</a:t></a:r>'.repeat(n * 3)}</a:p></a:tc></a:tr></a:tbl>`.replace(/^(.*)$/s, '<p:graphicFrame>$1</p:graphicFrame>'),
      shape('', '<a:p>'.repeat(n) + '</a:p>'.repeat(n)), '<a:tbl><a:tr><a:tc>'.repeat(n) + '</a:tc></a:tr></a:tbl>'.repeat(n),
    ]) {
      const start = performance.now();
      deck([{ xml }]);
      expect(performance.now() - start).toBeLessThan(4000);
    }
    const start = performance.now();
    expect(deck(Array.from({ length: 1500 }, (_, i) => ({ xml: shape('title', p(`S${i}`)), notes: shape('body', text) }))).sections).toHaveLength(1500);
    expect(performance.now() - start).toBeLessThan(5000);
  }, 60_000);
});
