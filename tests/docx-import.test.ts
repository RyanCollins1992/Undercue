import { readFileSync } from 'node:fs';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { importDocx } from '../src/lib/office/docx';
import { sourceKind } from '../src/lib/source';
import { validateDemo, type Demo, type Section } from '../src/model';

const fixture = (name: string) => new Uint8Array(readFileSync(`tests/fixtures/${name}`));
const plain = (html: string) => html.replace(/<\/(p|li|h3)>/g, '\n').replace(/<[^>]+>/g, '').replace(/\n+/g, '\n').trim();
const flags = (d: Demo) => [...d.notes, ...d.sections.flatMap(s => s.flags)].map(f => f.message).join('\n');
const all = (s: Section) => s.script + s.actions + s.points + s.reminders + s.transition;

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:a="a" xmlns:v="v" xmlns:m="m" xmlns:r="r"';
const RELS = (main: string) => `<Relationships xmlns="p"><Relationship Id="1" Type="http://x/relationships/officeDocument" Target="${main}"/></Relationships>`;
/** A Word file with this body. */
const file = (body: string, more: Record<string, string> = {}, main = 'word/document.xml') => zipSync(Object.fromEntries(Object.entries({
  '_rels/.rels': RELS(main), [main]: `<?xml version="1.0"?><w:document ${W}><w:body>${body}</w:body></w:document>`, ...more,
}).map(([k, v]) => [k, strToU8(v)])));
const run = (text: string, props = '') => `<w:r><w:rPr>${props}</w:rPr><w:t xml:space="preserve">${text}</w:t></w:r>`;
const p = (text: string, props = '') => `<w:p><w:pPr>${props}</w:pPr>${text.startsWith('<') ? text : text && run(text)}</w:p>`;
const h = (text: string, level = 1) => p(text, `<w:outlineLvl w:val="${level - 1}"/>`);
const doc = (body: string, more?: Record<string, string>) => importDocx(file(body, more), 'my-talk.docx');
const script = (body: string, more?: Record<string, string>) => doc(body, more).sections.map(s => s.script).join('');
const lines = (body: string, more?: Record<string, string>) => plain(script(body, more)).split('\n');

describe('a talk written in Word', () => {
  const d = importDocx(fixture('talk.docx'), 'bees.docx');
  const [intro, costs, end] = d.sections;
  it('takes the name from the title and a section from each heading', () => {
    expect(d.name).toBe('Keeping Bees at Home');
    expect(d.sections.map(s => [s.title, s.kind, s.minutes])).toEqual([['Introduction', 'intro', 2], ['Costs & kit', 'main', undefined], ['Wrap-up', 'conclusion', undefined]]);
    expect(d.source).toMatchObject({ kind: 'word', fileName: 'bees.docx', pageCount: 0 });
    expect(plain(end.script)).toBe('Thank you.');
  });
  it('keeps the words, bold, italic, lists and smaller headings in order', () => {
    expect(plain(intro.script).split('\n')).toEqual([
      'Hello and welcome. I have kept bees for ten years, and I will never regret it.', 'There are two things to know:',
      '1. Bees need water.', '2. Bees need space.', 'And patience.', 'A quick story', 'The first winter I lost every hive.',
    ]);
    expect(intro.script).toContain('Hello and <strong>welcome</strong>. I have kept bees for <em>ten</em> years');
    expect(intro.script).toContain('<ul><li><p>And patience.</p></li></ul><h3>A quick story</h3>');
    expect(intro.actions + intro.points + intro.reminders + intro.transition).toBe('');
  });
  it('leaves out images with a note, drops link addresses, and turns tables into notes', () => {
    expect(intro.flags.map(f => f.message).join()).toMatch(/An image was left out/);
    expect(JSON.stringify(d)).not.toContain('example.com');
    expect(costs.script).toBe('<p>See the guide. TBC: supplier. Use &lt;b&gt;plain&lt;/b&gt; words.</p>');
    expect(plain(costs.points).split('\n')).toEqual(['Item — Price', 'Hive — £150', 'Suit — £60']);
    expect(flags(d)).toMatch(/unconfirmed/);
  });
  it('gives the same script every time, and the saved script opens again', () => {
    const strip = (x: Demo) => JSON.stringify(x.sections.map(s => [s.title, all(s), s.flags.map(f => f.message)]));
    expect(strip(importDocx(fixture('talk.docx'), 'bees.docx'))).toBe(strip(d));
    expect(validateDemo(JSON.parse(JSON.stringify(d)))?.source?.kind).toBe('word');
  });
});

it('a plan with "Say:" lines is sorted into the same fields as a PDF plan', () => {
  const [part, list] = importDocx(fixture('labelled.docx'), 'plan.docx').sections;
  expect(part.title).toBe('Part 1. Sign in');
  expect(plain(part.script).split('\n')).toEqual(['Everything you see today runs on this laptop.', 'Open the board', 'This is our week.']);
  expect(plain(part.actions)).toMatch(/Click Sign in\.[\s\S]*Open the board[\s\S]*Three columns/);
  expect(plain(part.reminders)).toMatch(/slow first load/);
  expect(list.kind).toBe('reference');
});

describe('Word headings', () => {
  const styles = (s: string) => ({ 'word/_rels/document.xml.rels': '<Relationships><Relationship Id="1" Type="http://x/relationships/styles" Target="styles.xml"/></Relationships>', 'word/styles.xml': `<w:styles ${W}>${s}</w:styles>` });
  it('are found through the style a style is based on, in any language', () => {
    const s = styles('<w:style w:type="paragraph" w:styleId="berschrift1"><w:name w:val="heading 1"/></w:style><w:style w:type="paragraph" w:styleId="Mine"><w:name w:val="Mine"/><w:basedOn w:val="berschrift1"/></w:style>');
    expect(doc(p('Eins', '<w:pStyle w:val="berschrift1"/>') + p('a') + p('Zwei', '<w:pStyle w:val="Mine"/>') + p('b'), s).sections.map(x => x.title)).toEqual(['Eins', 'Zwei']);
  });
  it('a title and one big heading both keep their words', () => {
    const s = styles('<w:style w:styleId="T"><w:name w:val="Title"/></w:style><w:style w:styleId="S"><w:name w:val="Subtitle"/></w:style>');
    const d = doc(p('My talk', '<w:pStyle w:val="T"/>') + p('For the club', '<w:pStyle w:val="S"/>') + h('Everything') + h('A', 2) + p('a') + h('B', 2) + p('b'), s);
    expect([d.name, ...d.sections.map(x => x.title)]).toEqual(['My talk', 'Everything', 'A', 'B']);
    expect(flags(d)).toMatch(/For the club/);
  });
  it('the table of contents is left out, and says so', () => {
    const s = styles('<w:style w:styleId="TOC1"><w:name w:val="toc 1"/></w:style>');
    const d = doc(p('One 3', '<w:pStyle w:val="TOC1"/>') + h('One') + p('a'), s);
    expect(d.sections.map(x => x.title)).toEqual(['One']);
    expect(flags(d)).toMatch(/table of contents was left out/i);
  });
  it('short bold lines are used when there are none, and says so', () => {
    const b = (t: string) => p(run(t, '<w:b/>'));
    const d = doc(b('Opening') + p('Hello.') + b('The end') + p('Bye.'));
    expect(d.sections.map(x => x.title)).toEqual(['Opening', 'The end']);
    expect(flags(d)).toMatch(/bold lines were used as headings/i);
    expect(doc(p('Hello.') + b('Raise your glasses!')).sections[0].script).toBe('<p>Hello.</p><p><strong>Raise your glasses!</strong></p>');
  });
  it('without any, a page break or two empty lines start a section', () => {
    const d = doc(p('a') + p('') + p('b') + p('') + p('') + p('c') + p('<w:r><w:br w:type="page"/></w:r>') + p('d'));
    expect(d.sections.map(x => plain(x.script))).toEqual(['a\nb', 'c', 'd']);
    expect(d.name).toBe('my talk');
    const br = '<w:r><w:br w:type="page"/></w:r>';
    const split = (body: string) => doc(body).sections.map(x => plain(x.script));
    expect(split(p(run('a') + br) + p('b'))).toEqual(['a', 'b']);
    expect(split(p('a') + p(br + run('b')))).toEqual(['a', 'b']);
    expect(split(p(run('one') + br + run('two')))).toEqual(['one', 'two']);
    const item = (t: string) => p(t, '<w:numPr><w:numId w:val="1"/></w:numPr>');
    const bullets = numbering1('<w:numFmt w:val="bullet"/>');
    const inList = (body: string) => doc(body, bullets).sections.map(s => plain(s.script));
    expect(inList(item(run('a') + br) + item('b'))).toEqual(['a', 'b']);
    expect(inList(item(run('a') + br + run('b')) + item('c'))).toEqual(['a', 'b\nc']);
    expect(split(p('a') + p('') + p('<w:r><w:drawing><a:blip/></w:drawing></w:r>') + p('b'))).toEqual(['a\nb']);
  });
});

describe('Word text', () => {
  it('Word splitting a line into pieces makes no difference', () => {
    expect(script(p(run('He') + '<w:proofErr/>' + run('llo ', '<w:b w:val="0"/>') + run('the', '<w:b/>') + run('re', '<w:b w:val="true"/>')))).toBe('<p>Hello <strong>there</strong></p>');
  });
  it('line breaks start a new line, and tabs and special hyphens are kept', () => {
    expect(lines(p('<w:r><w:t>one</w:t><w:br/><w:t>two</w:t><w:tab/><w:t>x</w:t><w:noBreakHyphen/><w:t>y</w:t></w:r>'))).toEqual(['one', 'two x-y']);
  });
  it('symbols are kept where there is a match, and mentioned where there is none', () => {
    const sym = (font: string, char: string) => `<w:r><w:sym w:font="${font}" w:char="${char}"/></w:r>`;
    const known = doc(p(run('up ') + sym('Wingdings', 'F0E0') + run(' 5') + sym('Symbol', 'F0B0')));
    expect(plain(known.sections[0].script)).toBe('up → 5°');
    expect(flags(known)).not.toMatch(/left out/);
    expect(flags(doc(p(run('x') + sym('Webdings', 'F021'))))).toMatch(/left out: symbols/);
    expect(lines(p('<w:r><w:t>a</w:t><w:ptab/><w:t>b</w:t></w:r>'))).toEqual(['a b']);
  });
  it('equations are left out with a note, because their layout carries the meaning', () => {
    const d = doc(p(run('Half is ') + '<m:oMath><m:f><m:num><m:r><m:t>1</m:t></m:r></m:num><m:den><m:r><m:t>2</m:t></m:r></m:den></m:f></m:oMath>' + run('.')));
    expect(plain(d.sections[0].script)).toBe('Half is .');
    expect(flags(d)).toMatch(/left out: equations/);
  });
  it('empty form fields, reading aids and an automatic table of contents are not speech', () => {
    const field = `<w:sdt><w:sdtPr><w:showingPlcHdr/></w:sdtPr><w:sdtContent>${run('Click or tap here')}</w:sdtContent></w:sdt>`;
    const filled = `<w:sdt><w:sdtPr/><w:sdtContent>${run('Sam')}</w:sdtContent></w:sdt>`;
    expect(lines(p(run('Hi ') + filled + field))).toEqual(['Hi Sam']);
    expect(lines(p(`<w:r><w:ruby><w:rt>${run('kana')}</w:rt><w:rubyBase>${run('KANJI')}</w:rubyBase></w:ruby></w:r>`))).toEqual(['KANJI']);
    const toc = doc(`<w:sdt><w:sdtPr><w:docPartObj><w:docPartGallery w:val="Table of Contents"/></w:docPartObj></w:sdtPr><w:sdtContent>${p('One 3')}</w:sdtContent></w:sdt>` + h('One') + p('a'));
    expect(toc.sections.map(x => x.title)).toEqual(['One']);
    expect(flags(toc)).toMatch(/table of contents/);
  });
  it('only real typewriter fonts count as code', () => {
    const f = (font: string) => script(p(run('x', `<w:rFonts w:ascii="${font}"/>`)));
    expect([f('Monotype Corsiva'), f('Roboto Mono')]).toEqual(['<p>x</p>', '<p><code>x</code></p>']);
  });
  it('half characters are dropped, so the script can be saved', () => {
    expect(lines(p('a&#xD800;b'))).toEqual(['ab']);
    // nor made by shortening a note in the middle of an emoji
    expect(JSON.stringify(doc(p('TBC ' + 'x'.repeat(84) + '😀 and more')))).not.toMatch(/\\ud/i);
  });
  it('entities are read once', () => {
    expect(script(p('A &amp;lt;b&amp;gt; &#8211; &#x201C;q&#x201D; <![CDATA[<i>]]>'))).toBe('<p>A &amp;lt;b&amp;gt; – “q” &lt;i&gt;</p>');
  });
  it('tracked changes: suggested additions stay, deletions and moves away go, and it says so', () => {
    const d = doc(p(`<w:ins>${run('new ')}</w:ins><w:del><w:r><w:delText>old</w:delText></w:r></w:del><w:moveFrom>${run('gone')}</w:moveFrom>${run('text')}`));
    expect(plain(d.sections[0].script)).toBe('new text');
    expect(flags(d)).toMatch(/tracked changes/i);
  });
  it('an earlier format kept by tracked changes is ignored', () => {
    expect(script(p(run('x', '<w:rPrChange><w:rPr><w:b/></w:rPr></w:rPrChange>')))).toBe('<p>x</p>');
  });
  it('hidden text, comments and footnotes are left out, and it says so', () => {
    const d = doc(p(run('shown') + run(' secret', '<w:vanish/>') + '<w:r><w:footnoteReference w:id="2"/></w:r><w:r><w:commentReference w:id="1"/></w:r>'));
    expect(plain(d.sections[0].script)).toBe('shown');
    for (const word of ['hidden text', 'footnotes', 'comments']) expect(flags(d)).toContain(word);
    expect(flags(doc(p('x')))).not.toMatch(/left out/);
  });
  it('says so when it leaves out an embedded document or decorative text', () => {
    expect(flags(doc(p('x') + '<w:altChunk r:id="rId5"/>'))).toMatch(/left out: embedded documents/);
    expect(flags(doc(p(run('x') + '<w:r><w:pict><v:textpath string="Hooray"/></w:pict></w:r>')))).toMatch(/left out: decorative text/);
  });
  it('a document with only a title keeps it', () => {
    const styles = { 'word/_rels/document.xml.rels': '<Relationships><Relationship Id="1" Type="http://x/relationships/styles" Target="styles.xml"/></Relationships>', 'word/styles.xml': `<w:styles ${W}><w:style w:styleId="T"><w:name w:val="Title"/></w:style></w:styles>` };
    expect(doc(p('Bees', '<w:pStyle w:val="T"/>'), styles).sections.map(s => s.title)).toEqual(['Bees']);
    const d = doc(p('Agenda', '<w:pStyle w:val="T"/>') + p('x'), styles);
    expect(d.name).toBe('my talk');
    expect(flags(d)).toMatch(/title “Agenda”/);
  });
  it('a text box is read once, after its paragraph', () => {
    const box = `<w:txbxContent>${p('in the box')}</w:txbxContent>`;
    expect(lines(p(`${run('before')}<w:r><mc:AlternateContent><mc:Choice>${box}</mc:Choice><mc:Fallback><w:pict>${box}</w:pict></mc:Fallback></mc:AlternateContent></w:r>${run(' after')}`))).toEqual(['before after', 'in the box']);
  });
  it('an image kept on a website is never fetched, only counted', () => {
    const d = doc(p('x') + p('<w:r><w:drawing><a:blip r:link="rId9"/></w:drawing></w:r>'), { 'word/_rels/document.xml.rels': '<Relationships><Relationship Id="rId9" Type="http://x/relationships/image" Target="https://example.com/spy.png" TargetMode="External"/></Relationships>' });
    expect(flags(d)).toMatch(/An image was left out/);
    expect(JSON.stringify(d)).not.toContain('example.com');
  });
});

describe('Word lists and tables', () => {
  const numbering = (levels: string, nums = '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="0"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>') => ({
    'word/_rels/document.xml.rels': '<Relationships><Relationship Id="1" Type="http://x/relationships/numbering" Target="/word/numbering.xml"/></Relationships>',
    'word/numbering.xml': `<w:numbering ${W}><w:abstractNum w:abstractNumId="0">${levels}</w:abstractNum>${nums}</w:numbering>`,
  });
  const lvl = (i: number, fmt: string, text: string, start = 1) => `<w:lvl w:ilvl="${i}"><w:start w:val="${start}"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${text}"/></w:lvl>`;
  const li = (text: string, num = 1, level = 0) => p(text, `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${num}"/></w:numPr>`);
  it('numbers are worked out as Word shows them', () => {
    const n = numbering(lvl(0, 'decimal', '%1.') + lvl(1, 'lowerLetter', '%2)') + lvl(2, 'upperRoman', '%1.%3'));
    expect(lines(li('a') + li('b', 1, 1) + li('c', 1, 1) + li('d') + p('gap') + li('e') + li('f', 1, 1) + li('g', 1, 2) + li('h', 2), n)).toEqual(['1. a', 'a) b', 'b) c', '2. d', 'gap', '3. e', 'a) f', '3.I g', '1. h']);
  });
  it('bullets are bullets, and "no list" is not a list', () => {
    expect(script(li('a') + li('b', 0), numbering(lvl(0, 'bullet', '·')))).toBe('<ul><li><p>a</p></li></ul><p>b</p>');
  });
  it('a tick box at the start of a line stays one', () => {
    expect(lines(p('☐ Charger') + p('☒ Laptop'))).toEqual(['☐ Charger', '☑ Laptop']);
  });
  const row = (...cells: string[]) => `<w:tr>${cells.map(c => `<w:tc><w:tcPr/>${c.startsWith('<') ? c : p(c)}</w:tc>`).join('')}</w:tr>`;
  const head = (...cells: string[]) => row(...cells).replace('<w:tr>', '<w:tr><w:trPr><w:tblHeader/></w:trPr>');
  const points = (rows: string) => plain(doc(p('x') + `<w:tbl>${rows}</w:tbl>`).sections[0].points).split('\n');
  it('a table without marked headings keeps its first row as it is', () => {
    expect(points(row('Welcome', 'Anna') + row('Coffee', 'Ben'))).toEqual(['Welcome — Anna', 'Coffee — Ben']);
    expect(plain(doc(p('x') + `<w:tbl>${row('9:00', 'Welcome')}${row('9:10', 'Coffee')}</w:tbl>`).sections[0].points).split('\n')).toEqual(['9:00 — Welcome', '9:10 — Coffee']);
  });
  it('marked or bold headings are shown with each cell, and a title across the top is kept', () => {
    expect(points(head('Item', 'Price') + row('Hive', '£150'))).toEqual(['Item: Hive — Price: £150']);
    expect(points(row(p(run('Item', '<w:b/>')), p(run('Price', '<w:b/>'))) + row('Hive', '£150'))).toEqual(['Item: Hive — Price: £150']);
    const title = `<w:tr><w:trPr><w:tblHeader/></w:trPr><w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr>${p('Running order')}</w:tc></w:tr>`;
    expect(points(title + row('Welcome', 'Anna'))).toEqual(['Running order', 'Welcome — Anna']);
  });
  it('an ordinary table never turns a talk into a plan', () => {
    for (const word of ['Description', 'Speaker']) {
      const [s] = doc(p('Friends, thank you for coming.') + p('Open your hearts tonight.') + p('Remember this day.') + `<w:tbl>${head('Item', word)}${row('Hive', 'A wooden box')}</w:tbl>`).sections;
      expect(plain(s.script).split('\n')).toEqual(['Friends, thank you for coming.', 'Open your hearts tonight.', 'Remember this day.']);
      expect(plain(s.points)).toBe(`Item: Hive — ${word}: A wooden box`);
    }
  });
  it('a table of names and values is not a plan, whatever its first word is', () => {
    for (const word of ['Script', 'Say', 'Problem', 'Question', 'Action']) {
      const [s] = doc(`<w:tbl>${row(word, 'Jane Smith')}${row('Date', '4 May')}</w:tbl>` + p('Friends, thank you for coming.') + p('Open your hearts tonight.') + p('Remember this day.')).sections;
      expect(plain(s.script).split('\n'), word).toEqual(['Friends, thank you for coming.', 'Open your hearts tonight.', 'Remember this day.']);
      expect(plain(s.points).split('\n'), word).toEqual([`${word} — Jane Smith`, 'Date — 4 May']);
    }
  });
  it('nor is a table with such a word as its title', () => {
    const title = `<w:tr><w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr>${p('Script')}</w:tc></w:tr>`;
    const [s] = doc(`<w:tbl>${title}${row('Date', '4 May')}${row('Place', 'Hall')}</w:tbl>` + p('Friends, thank you for coming.') + p('Open your hearts tonight.')).sections;
    expect(plain(s.script).split('\n')).toEqual(['Friends, thank you for coming.', 'Open your hearts tonight.']);
    expect(plain(s.points).split('\n')).toEqual(['Script', 'Date — 4 May', 'Place — Hall']);
  });
  it('a row can\'t start further in than a table is wide', () => {
    const time = (by: number) => Math.min(...[1, 2].map(() => {
      const start = performance.now();
      expect(points(`<w:tr><w:trPr>${`<w:gridBefore w:val="${by}"/>`.repeat(300_000)}</w:trPr><w:tc>${p('a')}</w:tc></w:tr>` + row('b', 'c'))).toEqual(['a', 'b — c']);
      return performance.now() - start;
    }));
    expect(time(63) / time(0)).toBeLessThan(2.5); // about 6 without the limit, and it fills the memory
  }, 60_000);
  it('an unmarked plan table is still known by its headings', () => {
    const [slides] = doc(`<w:tbl>${row('Slide', 'Script')}${row('1', 'Hello everyone')}</w:tbl>`).sections;
    expect([plain(slides.script), plain(slides.points)]).toEqual(['Hello everyone', 'Slide: 1']);
    const [s] = doc(`<w:tbl>${row('Do', 'Say')}${row('Click go', 'Hello all')}</w:tbl>`).sections;
    expect([plain(s.actions), plain(s.script)]).toEqual(['Click go', 'Click go\nHello all']);
  });
  it('a heading that is not shown with a cell is still kept', () => {
    expect(points(head('Item', 'Price', 'Ask Jo about delivery') + row('Hive', '£150', ''))).toEqual(['Ask Jo about delivery', 'Item: Hive — Price: £150']);
    expect(points(head('Problem', 'Call Ben first') + row('Bees gone', 'Look up'))).toEqual(['Bees gone', 'Call Ben first: Look up']);
  });
  it('an empty heading row, an empty title and rows that start further in are read as they look', () => {
    expect(points(head('', '') + row('A', 'B') + row('C', 'D'))).toEqual(['A — B', 'C — D']);
    const wide = (t: string) => `<w:tr><w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr>${p(t)}</w:tc></w:tr>`;
    expect(points(wide('') + row('A', 'B'))).toEqual(['A — B']);
    const d = doc(p('x') + `<w:tbl>${wide('Day one')}${row('A', 'B')}</w:tbl>`);
    expect(flags(d)).toMatch(/Converted 1 table /);
    const later = row('£5').replace('<w:tr>', '<w:tr><w:trPr><w:gridBefore w:val="1"/></w:trPr>');
    expect(points(head('Item', 'Price') + row('Hive', '£150') + later)).toEqual(['Item: Hive — Price: £150', 'Price: £5']);
  });
  it('a heading keeps an automatic number that has a word in it', () => {
    const nh = (t: string) => p(t, '<w:outlineLvl w:val="0"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>');
    const titles = (text: string, fmt = 'decimal') => doc(nh('Intro') + p('a') + nh('Bees') + p('b'), numbering(lvl(0, fmt, text))).sections.map(s => s.title);
    expect(titles('Part %1:')).toEqual(['Part 1: Intro', 'Part 2: Bees']);
    expect(titles('%1.')).toEqual(['Intro', 'Bees']);
    expect(titles('%1.', 'upperRoman')).toEqual(['Intro', 'Bees']);
  });
  it('a list defined by a list style has its numbers', () => {
    const n = numbering('<w:numStyleLink w:val="Mine"/>');
    n['word/numbering.xml'] = n['word/numbering.xml'].replace('</w:abstractNum>', `</w:abstractNum><w:abstractNum w:abstractNumId="7"><w:styleLink w:val="Mine"/>${lvl(0, 'decimal', '%1)')}</w:abstractNum>`);
    expect(lines(li('a') + li('b'), n)).toEqual(['1) a', '2) b']);
  });
  it('a plan table keeps every column', () => {
    const [s] = doc(`<w:tbl>${row('Step', 'Action', 'Say', 'Details', 'Notes')}${row('1', 'Click Sign in', 'Hello all', 'Slow', 'Ask Jo')}</w:tbl>`).sections;
    expect([plain(s.script), plain(s.actions)]).toEqual(['Click Sign in\nHello all', 'Click Sign in']);
    expect(plain(s.points)).toBe('Slow\nNotes: Ask Jo');
  });
  it('list numbers follow numbered headings', () => {
    const n = numbering(lvl(0, 'decimal', '%1') + lvl(1, 'decimal', '%1.%2'));
    const nh = (t: string) => p(t, '<w:outlineLvl w:val="0"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>');
    expect(doc(nh('One') + li('a', 1, 1) + nh('Two') + li('b', 1, 1), n).sections.map(s => plain(s.script))).toEqual(['1.1 a', '2.1 b']);
  });
  it('a one-column table is a box around text', () => {
    expect(lines(`<w:tbl>${row(p('one') + p('two'))}</w:tbl>` + p('three'))).toEqual(['one', 'two', 'three']);
  });
  it('merged cells keep the columns in line, and a table inside a cell keeps its words', () => {
    const wide = `<w:tr><w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr>${p('both')}</w:tc><w:tc>${p('last')}<w:tbl>${row('in', 'side')}</w:tbl></w:tc></w:tr>`;
    expect(plain(doc(p('x') + `<w:tbl>${head('A', 'B', 'C')}${wide}</w:tbl>`).sections[0].points)).toBe('B\nA: both — C: last in side');
  });
});

const numbering1 = (level: string) => ({
  'word/_rels/document.xml.rels': '<Relationships><Relationship Id="1" Type="http://x/relationships/numbering" Target="numbering.xml"/></Relationships>',
  'word/numbering.xml': `<w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0">${level}</w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`,
});

describe('files that are not what they should be', () => {
  it('a Word file is known by its name and its contents', () => {
    expect(sourceKind('a.DOCX', fixture('talk.docx'))).toBe('word');
    expect(() => sourceKind('a.docx', strToU8('hello'))).toThrow(/does not look like a Word document/);
    expect(() => sourceKind('a.docx', new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]))).toThrow(/password/);
    expect(() => sourceKind('a.doc', new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]))).toThrow(/save it as \.docx/i);
  });
  it('refuses another kind of zip, a damaged one, and one with no text', () => {
    expect(() => importDocx(zipSync({ 'a.txt': strToU8('hi') }), 'a.docx')).toThrow(/not a Word document/);
    expect(() => importDocx(zipSync({ '_rels/.rels': strToU8(RELS('xl/workbook.xml')), 'xl/workbook.xml': strToU8('<workbook/>') }), 'a.docx')).toThrow(/not a Word document/);
    expect(() => importDocx(fixture('talk.docx').slice(0, 9000), 'a.docx')).toThrow(/damaged/);
    expect(() => doc(p(''))).toThrow(/no text/);
    for (const bad of ['<w:p><w:r></w:p>', '<w:p', '<w:p a=b></w:p>']) expect(() => doc(bad), bad).toThrow(/damaged/);
  });
  it('refuses a zip bomb quickly, honest about its size or not', () => {
    const start = performance.now();
    const bomb = zipSync({ '_rels/.rels': strToU8(RELS('word/document.xml')), 'word/document.xml': new Uint8Array(60_000_000).fill(32) });
    expect(() => importDocx(bomb, 'a.docx')).toThrow(/too large/);
    const view = new DataView(bomb.buffer, bomb.byteOffset);
    let entry = view.getUint32(bomb.length - 6, true);
    entry += 46 + view.getUint16(entry + 28, true) + view.getUint16(entry + 30, true) + view.getUint16(entry + 32, true);
    view.setUint32(entry + 24, 1000, true);
    expect(() => importDocx(bomb, 'a.docx')).toThrow(/damaged/);
    expect(performance.now() - start).toBeLessThan(20_000);
  }, 60_000);
  it('refuses a file that lists the same part again and again', () => {
    const zip = zipSync({ '_rels/.rels': strToU8(RELS('word/document.xml')), 'word/document.xml': strToU8(`<w:document ${W}>${p('x')}</w:document>`), 'word/documenu.xml': strToU8(`<w:document ${W}>${p('y')}</w:document>`) });
    const text = Array.from(zip, b => String.fromCharCode(b)).join('').replaceAll('documenu', 'document');
    expect(() => importDocx(Uint8Array.from(text, c => c.charCodeAt(0)), 'a.docx')).toThrow(/damaged/);
  });
  it('refuses a file with its own definitions, the start of an "entity bomb"', () => {
    const xml = `<!DOCTYPE x [<!ENTITY a "aaaa">]><w:document ${W}><w:body>${p('&a;')}</w:body></w:document>`;
    expect(() => doc('', { 'word/document.xml': xml })).toThrow(/damaged/);
  });
  it('main text under another name is found, but never outside the file', () => {
    expect(importDocx(file(p('hi'), {}, 'word/document2.xml'), 'a.docx').sections).toHaveLength(1);
    expect(() => importDocx(zipSync({ '_rels/.rels': strToU8(RELS('../../secret.xml')) }), 'a.docx')).toThrow(/not a Word document/);
    // steps out of the file are dropped, so the path stays inside it
    expect(importDocx(zipSync({ '_rels/.rels': strToU8(RELS('../../in.xml')), 'in.xml': strToU8(`<w:document ${W}>${p('hi')}</w:document>`) }), 'a.docx').sections).toHaveLength(1);
  });
  it('very deep nesting and very long documents do not hang or crash', () => {
    const slowest = { ms: 0 };
    const cell = (t: string) => `<w:tc>${p(t)}</w:tc>`, n = 20_000;
    const long = numbering1(`<w:numFmt w:val="decimal"/><w:lvlText w:val="${'z'.repeat(n)}"/>`);
    const bodies = [
      p(`<w:r><w:t>a</w:t>${'<w:br/><w:t>b</w:t>'.repeat(n)}</w:r>`, '<w:numPr><w:numId w:val="1"/></w:numPr>'),
      p(`<w:r>${`<w:txbxContent>${p('b')}</w:txbxContent>`.repeat(n * 2)}</w:r>`),
      `<w:tbl><w:tr>${cell('a').repeat(4000)}</w:tr>${`<w:tr>${cell('a')}${cell('b')}</w:tr>`.repeat(4000)}</w:tbl>`,
      p('a', '<w:numPr><w:numId w:val="1"/></w:numPr>').repeat(2000),
      `<w:tbl><w:tr><w:trPr><w:tblHeader/></w:trPr>${cell('h'.repeat(n))}${cell('i')}</w:tr>${`<w:tr>${cell('a')}${cell('b')}</w:tr>`.repeat(2000)}</w:tbl>`,
    ];
    for (const body of bodies) {
      const start = performance.now(); const d = doc(body, long); slowest.ms = Math.max(slowest.ms, performance.now() - start);
      expect(JSON.stringify(d).length).toBeLessThan(5_000_000);
    }
    expect(() => doc('<w:tbl><w:tr><w:tc>'.repeat(n) + p('x') + '</w:tc></w:tr></w:tbl>'.repeat(n))).toThrow(/damaged/);
    const boxes = 40_000;
    let start = performance.now();
    expect(() => doc('<w:p><w:txbxContent>'.repeat(boxes) + p('x') + '</w:txbxContent></w:p>'.repeat(boxes))).toThrow(/damaged/);
    slowest.ms = Math.max(slowest.ms, performance.now() - start);
    for (const list of ['', '<w:numPr><w:numId w:val="1"/></w:numPr>']) {
      start = performance.now(); doc(p('<w:r>' + '<w:br w:type="page"/><w:t>b</w:t>'.repeat(120_000) + '</w:r>', list), numbering1('<w:numFmt w:val="bullet"/>')); slowest.ms = Math.max(slowest.ms, performance.now() - start);
    }
    start = performance.now(); doc(h('(1m '.repeat(60_000)) + p('x')); slowest.ms = Math.max(slowest.ms, performance.now() - start);
    for (const body of ['<w:sdt>'.repeat(100_000) + p('x') + '</w:sdt>'.repeat(100_000), p('Hello there.').repeat(60_000), p(run('ab ').repeat(60_000))]) {
      const start = performance.now(); doc(body); slowest.ms = Math.max(slowest.ms, performance.now() - start);
    }
    expect(slowest.ms).toBeLessThan(4000);
  }, 60_000);
});
