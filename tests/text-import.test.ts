import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeText, sourceKind } from '../src/lib/source';
import { importText } from '../src/lib/text/import';
import { parseText } from '../src/lib/text/markdown';
import { validateDemo, type Demo, type Section } from '../src/model';

const fixture = (name: string) => new Uint8Array(readFileSync(`tests/fixtures/${name}`));
const bytes = (s: string) => new TextEncoder().encode(s);
const md = (s: string) => importText(bytes(s), 'notes.md', 'markdown');
const txt = (s: string) => importText(bytes(s), 'notes.txt', 'text');
const plain = (html: string) => html.replace(/<\/(p|li|h3)>/g, '\n').replace(/<[^>]+>/g, '').replace(/\n+/g, '\n').trim();
const flags = (d: Demo) => [...d.notes, ...d.sections.flatMap(s => s.flags)].map(f => f.message).join('\n');
const FIELDS = ['script', 'actions', 'points', 'reminders', 'transition'] as const;
const all = (s: Section) => FIELDS.map(f => s[f]).join('');

describe('a plain speech in a text file', () => {
  const d = importText(fixture('toast.txt'), 'wedding-toast.txt', 'text');
  it('keeps every word in the speaking script, in order', () => {
    const words = (s: string) => s.split(/\s+/).filter(Boolean);
    expect(words(d.sections.map(s => plain(s.script)).join(' '))).toEqual(words(new TextDecoder().decode(fixture('toast.txt'))));
    for (const s of d.sections) for (const f of FIELDS) if (f !== 'script') expect(s[f], f).toBe('');
  });
  it('joins lines that were wrapped, and keeps the other line breaks', () => {
    expect(plain(d.sections[0].script).split('\n')).toEqual([
      'Good evening, everyone. My name is Sam, and I will never forget the day I met Alex.',
      'Open your hearts for a moment and think back to that summer. It rained every single day, and nobody minded',
      'because we were laughing too much.',
      'Remember, a good marriage is a long conversation.',
      "Next, let's raise a glass.",
    ]);
  });
  it('starts a new section at a gap of two empty lines, and says so', () => {
    expect(d.sections.map(s => s.title)).toEqual(['Section 1', 'Section 2']);
    expect(flags(d)).toMatch(/No headings were found/);
  });
  it('is named after the file and remembers what it came from', () => {
    expect(d.name).toBe('wedding toast');
    expect(d.source).toMatchObject({ fileName: 'wedding-toast.txt', kind: 'text', pageCount: 0, ocrUsed: false });
    expect(d.sections[0].pages).toEqual([]);
  });
  it('is one section when there are no gaps', () => {
    const one = txt('Hello.\n\nGoodbye.');
    expect(one.sections.map(s => s.title)).toEqual(['Section 1']);
    expect(flags(one)).toMatch(/everything is in one section/);
  });
  it('leaves stars, underscores and angle brackets alone', () => {
    expect(txt('Use *this* and my_file_name, 2 * 3 * 4 <b>').sections[0].script).toBe('<p>Use *this* and my_file_name, 2 * 3 * 4 &lt;b&gt;</p>');
  });
});

describe('a Markdown talk', () => {
  const d = importText(fixture('talk.md'), 'bees.md', 'markdown');
  const [intro, costs, end] = d.sections;
  it('takes the name from the only top heading and a section from each heading below it', () => {
    expect(d.name).toBe('Keeping Bees at Home');
    expect(d.sections.map(s => [s.title, s.kind, s.minutes])).toEqual([['Introduction', 'intro', 2], ['Costs & kit', 'main', undefined], ['Wrap-up', 'conclusion', undefined]]);
    expect(plain(end.script)).toBe('Thank you.');
  });
  it('keeps the words, lists and smaller headings in order in the speaking script', () => {
    expect(plain(intro.script).split('\n')).toEqual([
      'Hello and welcome. I have kept bees for ten years, and I still get stung.', 'There are three things to know:',
      '1. Bees need water.', '2. Bees need space and a quiet corner.', 'Bees do not need &lt;script&gt;alert(1)&lt;/script&gt; you.',
      'A quick story', 'The first winter I lost every hive.',
    ]);
    expect(intro.script).toContain('<strong>welcome</strong>');
    expect(intro.script).toContain('<em>ten</em>');
    expect(intro.points + intro.actions + intro.reminders + intro.transition).toBe('');
  });
  it('shows HTML from the file as text, never as HTML', () => {
    for (const s of d.sections) expect(all(s).replace(/<\/?(p|ul|li|strong|em|code|h3)>/g, '')).not.toMatch(/[<>]/);
  });
  it('keeps the words of links, drops their addresses, and says when an image was left out', () => {
    expect(costs.script).toContain('See the guide and <code>smoker_v2</code>.');
    expect(JSON.stringify(d)).not.toContain('example.com');
    expect(JSON.stringify(d)).not.toContain('hive.png');
    expect(intro.flags.map(f => f.message).join()).toMatch(/image/);
    expect(costs.flags.map(f => f.message).join()).not.toMatch(/an image/);
  });
  it('turns a table into notes and asks for a check, without mentioning PDF pages', () => {
    expect(plain(costs.points).split('\n')).toEqual(['Item: Hive — Price: £150', 'Item: Suit | gloves — Price: £60']);
    expect(flags(d)).toMatch(/Converted 1 table into notes/);
    expect(flags(d)).toMatch(/unconfirmed/);
    expect(flags(d)).not.toMatch(/PDF|page/i);
  });
});

describe('a Markdown plan with labels', () => {
  const d = importText(fixture('labelled.md'), 'tour.md', 'markdown');
  it('sorts it into the same fields as a PDF plan', () => {
    const [p] = d.sections;
    expect(p.title).toBe('Part 1. Sign in');
    expect(plain(p.script).split('\n')).toEqual(['Everything you see today runs on this laptop.', 'Open the board', 'This is our week.']);
    expect(p.script).toContain('<h3>Open the board</h3>');
    expect(plain(p.actions)).toMatch(/Click Sign in\.[\s\S]*Open the board[\s\S]*☐ Close other tabs/);
    expect(plain(p.reminders)).toMatch(/slow first load/);
    expect(d.sections[1].kind).toBe('reference');
  });
});

describe('Markdown details', () => {
  const titles = (s: string) => parseText(s, 'markdown').sections.map(x => x.title);
  const line = (s: string) => md(s).sections[0].script;
  it('several top headings are all sections', () => {
    expect(titles('# One\n\na\n\n## Sub\n\nb\n\n# Two\n\nc')).toEqual(['One', 'Two']);
  });
  it('a lone heading names the script and its section', () => {
    const d = md('# Toast\n\nHello.');
    expect([d.name, ...d.sections.map(s => s.title)]).toEqual(['Toast', 'Toast']);
  });
  it('underlined headings work, and text before the first heading is kept', () => {
    const d = md('Before.\n\nFirst\n-----\nx\n\nSecond\n------\ny');
    expect(d.sections.map(s => s.title)).toEqual(['Overview', 'First', 'Second']);
    expect(d.sections[0].script).toBe('<p>Before.</p>');
  });
  it('a line of dashes starts a new section when there are no headings', () => {
    expect(titles('a\n\n---\n\nb\n\n***\n\nc')).toEqual(['Section 1', 'Section 2', 'Section 3']);
  });
  it('a heading without text under it is kept', () => {
    expect(titles('# T\n\n## A\n\n## B\n\nx')).toEqual(['A', 'B']);
  });
  it('settings at the top of the file and comments are left out', () => {
    const d = md('---\ntitle: x\nsecret: y\n---\n\nHello <!-- hidden\n\nnote --> there.');
    expect(d.sections[0].script).toBe('<p>Hello there.</p>');
  });
  it('a code block keeps its lines and is not read as Markdown', () => {
    expect(line('```sh\n# not a heading\n*a*\n```')).toBe('<p><code># not a heading</code></p><p><code>*a*</code></p>');
  });
  it('emphasis only counts where Markdown says it does', () => {
    expect(line('**b** __b__ *i* _i_ ***bi***')).toBe('<p><strong>b b</strong> <em>i</em> <em>i</em> <strong><em>bi</em></strong></p>');
    expect(line('snake_case_name 2 * 3 * 4 \\*kept\\* **open')).toBe('<p>snake_case_name 2 * 3 * 4 *kept* **open</p>');
    expect(line('**bold with *italic* inside**')).toBe('<p><strong>bold with <em>italic</em> inside</strong></p>');
  });
  it('a sentence that starts with a code mark is not a code block', () => {
    expect(line('Intro\n\n```Hello``` is what we say.\n\nBye')).toBe('<p>Intro</p><p><code>Hello</code> is what we say.</p><p>Bye</p>');
    expect(line('```\na\n```js\nb\n```\nafter')).toBe('<p><code>a</code></p><p><code>```js</code></p><p><code>b</code></p><p>after</p>');
    expect(line('~~~ hold for applause\na\n~~~')).toBe('<p><code>hold for applause</code></p><p><code>a</code></p>');
    expect(line('Use `<!--` to open and `-->` to close.')).toBe('<p>Use <code>&lt;!--</code> to open and <code>--&gt;</code> to close.</p>');
  });
  it('dialogue in square brackets is kept', () => {
    const s = '[Sam]: ...what?\n\n[Alex]: #winning\n\n[Sam]: /shrug';
    expect(plain(line(s))).toBe(s.replace(/\n+/g, '\n'));
  });
  it('links and images with their address elsewhere in the file keep only their words', () => {
    const data = `data:image/png;base64,${'iVBOR'.repeat(2000)}`;
    const d = md(`See [the guide][1], [Notes][] and [Home]. ![][image1] ![x](${data})\n\n[1]: ./guide.md "Guide"\n[notes]: /notes\n[home]: https://example.com\n[image1]: <${data}>`);
    expect(d.sections[0].script).toBe('<p>See the guide, Notes and Home.</p>');
    expect(flags(d)).toMatch(/2 images were left out/);
  });
  it('says so when it leaves out settings, in case they were part of the talk', () => {
    expect(flags(md('---\nSam: Hello there\nAlex: Hi Sam\n---\n\nEnd'))).toMatch(/lines at the top of the file were left out/i);
    expect(flags(md('End'))).not.toMatch(/left out/);
  });
  it('only a real "Say:" label turns a speech into a plan', () => {
    const speech = '**Say it with me:** love wins.\n\nI will never forget that summer.\n\nNext, we danced.\n\n- **Speak slowly:** breathe.';
    const [s] = md(speech).sections;
    expect(plain(s.script).split('\n')).toEqual(['Say it with me: love wins.', 'I will never forget that summer.', 'Next, we danced.', 'Speak slowly: breathe.']);
    expect(md('Say: "Hi all."\n\nClick **Go**.').sections[0].actions).toContain('Click');
  });
  it('a line about the talk, such as "Script: Jane Smith", does not turn it into a plan', () => {
    for (const about of ['Script: Jane Smith', '**Script:** Jane Smith', '**Script:** Jane Smith\n\n**Narration:** Bob Jones', '**Wording:** second draft', 'Script: "Love Wins" by Jane Smith', '**Script:** “Love Wins”, second draft', '- **Talk track:** Jane']) {
      const [s] = md(`${about}\n\nFriends, thank you for coming.\n\nOpen your hearts tonight.\n\nRemember this day.`).sections;
      expect(plain(s.script).replaceAll('&quot;', '"').split('\n'), about).toEqual([...about.replace(/\*|^- /g, '').split('\n\n'), 'Friends, thank you for coming.', 'Open your hearts tonight.', 'Remember this day.']);
      expect(s.actions + s.points + s.reminders, about).toBe('');
    }
  });
  it('"Script:" still marks a plan when it is used like one', () => {
    for (const plan of ['Script: Hello all.\n\nClick **Go**.\n\nScript: Goodbye.', '**Script:** "Hello all."\n\nClick **Go**.', '**Do:** Click **Go**.\n\n**Script:** Hello all.', '**What to say:** Hello all.\n\nClick **Go**.',
      '**Narration:** Hello all.\n\nClick **Go**.\n\n**Narration:** Goodbye.', '**Talktrack:** "Hello all."\n\nClick **Go**.', '**Wording:** "Hello all".\n\nClick **Go**.']) {
      const [s] = md(plan).sections;
      expect(plain(s.actions), plan).toContain('Click Go.');
      expect(plain(s.script), plan).toMatch(/^Hello all\./);
    }
  });
  it('tables keep the words of their headings and of rows with gaps', () => {
    const points = (s: string) => plain(md(s).sections[0].points).split('\n');
    expect(points('| Feature | Free | Pro |\n|---|---|---|\n| Storage | 5 GB | 50 GB |')).toEqual(['Feature: Storage — Free: 5 GB — Pro: 50 GB']);
    const [s] = md('Open your hearts.\n\n| Item | Description |\n|---|---|\n| Hive | A box |').sections;
    expect([s.script, s.actions]).toEqual(['<p>Open your hearts.</p>', '']);
    expect(points('| Lights | Sound |\n|---|---|')).toEqual(['Lights — Sound']);
    expect(points('| Question | Answer |\n|---|---|\n| Why? | Because |\n| | Also this |')).toEqual(['Why?', 'Because', 'Also this']);
  });
  it('numbers count up only when they were all typed the same', () => {
    expect(plain(line('3. c\n2. b\n1. a')).split('\n')).toEqual(['3. c', '2. b', '1. a']);
    expect(plain(line('1. a\n1. b\n1. c')).split('\n')).toEqual(['1. a', '2. b', '3. c']);
  });
  it('a numbered line has its number and no bullet as well', () => {
    expect(line('1. a\n2. b\n- c')).toBe('<p>1. a</p><p>2. b</p><ul><li><p>c</p></li></ul>');
  });
  it('ticked boxes stay ticked', () => {
    expect(plain(line('- [x] done\n- [ ] to do')).split('\n')).toEqual(['☑ done', '☐ to do']);
  });
  it('a picture in the title does not make a section of its own', () => {
    const d = md('# ![logo](l.png) My talk\n\n## A\n\nHello');
    expect([d.name, ...d.sections.map(s => s.title)]).toEqual(['My talk', 'A']);
    expect(flags(d)).toMatch(/An image was left out/);
  });
  it('Windows line endings make no difference, and importing twice gives the same script', () => {
    const strip = (d: Demo) => JSON.stringify(d.sections.map(({ id, flags, ...s }) => ({ ...s, flags: flags.map(f => f.message) })));
    const s = new TextDecoder().decode(fixture('talk.md')).replace(/\r\n/g, '\n');
    expect(strip(md(s.replace(/\n/g, '\r\n')))).toBe(strip(md(s)));
    expect(strip(md(s))).toBe(strip(md(s)));
  });
  it('a huge file of unfinished marks does not hang', () => {
    // Each file is timed on its own, so a slow computer doesn't fail the test but a real hang does.
    let slowest = { ms: 0, file: '' };
    const time = (s: string) => {
      const start = performance.now();
      md(s);
      const ms = performance.now() - start;
      if (ms > slowest.ms) slowest = { ms, file: JSON.stringify(s.slice(0, 20)) };
    };
    for (const s of ['*a ', '**a ', '[a', '![', '`a ', '<!--', '| ', '_a_ ', '\\', '>', '> ', '- ']) { time('x ' + s.repeat(60_000)); time('x\n\n' + s.repeat(60_000)); }
    for (const s of ['[](', '[]("', '[]( "', '[a](data:', '[a][', '# a\n', '```a\n', '[a]: b\n']) time('x\n\n' + s.repeat(Math.floor(500_000 / s.length)));
    time(`|-|\n|-${' '.repeat(200_000)}x`);
    expect(slowest.ms, slowest.file).toBeLessThan(2000);
  }, 60_000);
  it('the saved script opens again', () => {
    const d = md('# A\n\nx');
    expect(validateDemo(JSON.parse(JSON.stringify(d)))?.source?.kind).toBe('markdown');
  });
});

describe('telling files apart', () => {
  it('goes by the contents for a PDF, and by the name for text', () => {
    expect(sourceKind('x.pdf', bytes('%PDF-1.7'))).toBe('pdf');
    expect(sourceKind('x.txt', bytes('%PDF-1.7'))).toBe('pdf');
    expect(sourceKind('X.TXT', bytes('hi'))).toBe('text');
    expect(sourceKind('a.b.md', bytes('hi'))).toBe('markdown');
    expect(sourceKind('x.markdown', bytes('hi'))).toBe('markdown');
  });
  it('refuses anything else, saying what does work', () => {
    expect(() => sourceKind('x.pdf', bytes('hi'))).toThrow(/does not look like a PDF/);
    expect(() => sourceKind('x.odt', bytes('PK'))).toThrow(/PDF, Word \(\.docx\), PowerPoint \(\.pptx\), text \(\.txt\) or Markdown \(\.md\)/);
  });
  it('a script saved before this existed counts as coming from a PDF', () => {
    const d = md('x');
    delete d.source!.kind;
    expect(validateDemo(d)?.source?.kind).toBe('pdf');
    expect(validateDemo({ ...d, source: { ...d.source, kind: 'exe' } })?.source?.kind).toBe('pdf');
  });
});

describe('reading text', () => {
  const utf16 = (s: string, big: boolean) => {
    const out = [big ? 0xfe : 0xff, big ? 0xff : 0xfe];
    for (const c of s) { const n = c.charCodeAt(0); out.push(...(big ? [n >> 8, n & 255] : [n & 255, n >> 8])); }
    return new Uint8Array(out);
  };
  it('reads UTF-8, UTF-16 and older Windows files', () => {
    expect(decodeText(bytes('Seán “hi”'))).toBe('Seán “hi”');
    expect(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, 0x68, 0x69]))).toBe('hi');
    expect(decodeText(utf16('Seán', false))).toBe('Seán');
    expect(decodeText(utf16('Seán', true))).toBe('Seán');
    expect(decodeText(new Uint8Array([0x53, 0x65, 0xe1, 0x6e, 0x20, 0x93, 0x68, 0x94]))).toBe('Seán “h”');
  });
  it('refuses empty, oversized and binary files', () => {
    expect(() => txt(' \n\n ')).toThrow(/no text/);
    expect(() => decodeText(new Uint8Array([0x4d, 0x5a, 0, 0, 1]))).toThrow(/not a text file/);
    expect(() => decodeText(new Uint8Array(2 * 1024 * 1024 + 1).fill(97))).toThrow(/2 MB/);
  });
});

it('a label may have its colon outside the bold: "**Say**: …"', () => {
  const [s] = md('**Say**: "Hi all."\n\nClick **Go**.').sections;
  expect([s.script, plain(s.actions)]).toEqual(['<p>Hi all.</p>', 'Click Go.']);
});

it('small headings one after another are all kept in a plan', () => {
  const [s] = md('# Plan\n\n## Part\n\n### Alpha\n\n#### Beta\n\nSay: "hello"').sections;
  expect(plain(s.script + s.points)).toMatch(/Beta[\s\S]*hello[\s\S]*Alpha/);
});

describe('plan tables', () => {
  const table = (...rows: string[][]) => [rows[0], rows[0].map(() => '---'), ...rows.slice(1)].map(r => `| ${r.join(' | ')} |`).join('\n');
  it('"Speaker notes" and "Speaking points" are words to say, "Speaker" and "Description" are not', () => {
    const says = (heading: string) => plain(md(table(['Do', heading], ['Click go', 'Hello everyone'])).sections[0].script).includes('Hello everyone');
    expect(['Speaker notes', 'Speaking points', 'Talk tracks', 'Speaker', 'Description'].map(says)).toEqual([true, true, true, false, false]);
  });
  it('one long heading does not stop it being a plan, and is shown once', () => {
    const long = 'What the audience should be seeing on the big screen at this very moment';
    const [s] = md(table(['Do', 'Say', long], ['Click go', 'Hi all', 'A map'], ['Click stop', 'Bye', 'Nothing'])).sections;
    expect(plain(s.script).split('\n')).toEqual(['Click go', 'Hi all', 'Click stop', 'Bye']);
    expect([plain(s.actions).split('\n'), plain(s.points).split('\n')]).toEqual([['Click go', 'Click stop'], [long, 'A map', 'Nothing']]);
    expect(all(s).split(long)).toHaveLength(2);
  });
  it('a very wide one does not hang', () => {
    const n = 200, start = performance.now();
    md(table([...Array(n).fill('Step'), ...Array(n).fill('Do'), 'Say'], ...Array(100).fill(Array(2 * n + 1).fill('a'))));
    expect(performance.now() - start).toBeLessThan(1500);
  });
});

it('only mentions a title that is really missing', () => {
  expect(flags(md('# Script\n\nHello.'))).not.toMatch(/left out/);
  expect(flags(md('# Script\n\n## One\n\nHello.'))).toMatch(/title “Script” was left out/);
});

it('many unclosed quotation marks do not hang', () => {
  const start = performance.now();
  md(`**Say:** "Hi."\n\n**Key message:** ${'“'.repeat(100_000)}`);
  expect(performance.now() - start).toBeLessThan(1500);
});

it('words after a quotation are kept in a plan', () => {
  const [s] = md('**Say:** "Hi."\n\n**Key message:** Open with “this is a long enough quotation here” and then smile at Anna.').sections;
  expect(plain(s.script)).toContain('this is a long enough quotation here');
  expect(plain(s.points)).toMatch(/Open with[\s\S]*and then smile at Anna\./);
});
