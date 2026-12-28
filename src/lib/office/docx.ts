// Makes a script from a Word document (.docx). It reads the text, headings,
// lists, tables, bold and italic. Everything else is ignored, and a note says
// what was left out. Follows the layout in ECMA-376, the published format.

import type { Demo } from '../../model';
import { buildDemo, isPlanHeader } from '../pdf/script';
import type { Run } from '../pdf/layout';
import type { Block } from '../pdf/structure';
import { sectionsFrom, type Part } from '../text/sections';
import { readXml, type Tag } from './xml';
import { DamagedFile, readParts } from './zip';

interface Style { name: string; basedOn?: string; outline?: number; bold?: boolean; italic?: boolean; list?: string; level?: number }
interface Level { format: string; text: string; start: number }
interface Lists {
  levels: Map<string, Map<number, Level>>;             // by abstract list, then depth
  lists: Map<string, { of: string; restart: Map<number, number> }>; // by list id
}
/** One paragraph as Word stores it. `breaks` are the lines that start on a new page. */
interface Para { runs: Run[][]; breaks: Set<number>; image?: boolean; style?: string; outline?: number; list?: string; level?: number; pageBreak?: boolean }
type Item = { para: Para } | { table: Item[][][]; header: boolean } | { image: true };

const MONO = /courier|consolas|menlo|monaco|lucida console|\bmono\b/i;
/** Word's own limit. Stops a small file from making a huge table. */
const MAX_COLUMNS = 63;
const MAX_NUMBER_TEXT = 40;
/** Tables and text boxes inside each other. No real document comes close. */
const MAX_DEPTH = 100;
/** Fills the columns a merged cell covers. */
const COVERED: Item[] = [];
/** Characters Word takes from its picture fonts. */
const SYMBOLS: Record<string, Record<string, string>> = {
  wingdings: { '4a': '☺', '6f': '☐', a7: '▪', a8: '☐', df: '←', e0: '→', e1: '↑', e2: '↓', e8: '→', fb: '✗', fc: '✓', fd: '☒', fe: '☑' },
  symbol: { a3: '≤', ae: '→', ac: '←', ad: '↑', af: '↓', b0: '°', b1: '±', b3: '≥', b4: '×', b7: '•', b8: '÷', b9: '≠' },
};
const off = (v: string | undefined) => v === '0' || v === 'false' || v === 'off' || v === 'none';

// ---------------------------------------------------------- finding the parts

/** The parts this one points to, by kind. Anything outside the file is ignored. */
function links(rels: string | undefined, folder: string): Map<string, string> {
  const found = new Map<string, string>();
  if (rels) readXml(rels, {
    open(t) {
      const kind = t.attr('Type')?.split('/').pop(), target = t.attr('Target');
      if (!kind || !target || t.attr('TargetMode') === 'External') return;
      const path: string[] = target.startsWith('/') ? [] : folder.split('/').filter(Boolean);
      for (const step of target.split('/')) {
        if (step === '..') path.pop();
        else if (step && step !== '.') path.push(step);
      }
      found.set(kind, path.join('/'));
    },
    close() {},
  });
  return found;
}

// ------------------------------------------------------------ styles and lists

function readStyles(xml: string | undefined): Map<string, Style> {
  const styles = new Map<string, Style>();
  let s: Style | null = null, skip = 0;
  if (xml) readXml(xml, {
    open(t) {
      // Formats for parts of a table don't describe the style itself.
      if (skip || t.name === 'w:tblStylePr') { skip++; return; }
      const v = t.attr('w:val');
      if (t.name === 'w:style') { s = { name: '' }; styles.set(t.attr('w:styleId') ?? '', s); }
      if (!s) return;
      if (t.name === 'w:name') s.name = v ?? '';
      if (t.name === 'w:basedOn') s.basedOn = v;
      if (t.name === 'w:outlineLvl') s.outline = Number(v);
      if (t.name === 'w:b') s.bold = !off(v);
      if (t.name === 'w:i') s.italic = !off(v);
      if (t.name === 'w:numId') s.list = v;
      if (t.name === 'w:ilvl') s.level = Number(v);
    },
    close(name) { if (skip) skip--; else if (name === 'w:style') s = null; },
  });
  return styles;
}

/** A value from a style, or from the styles it is based on. */
function inherited<K extends keyof Style>(styles: Map<string, Style>, id: string | undefined, key: K): Style[K] | undefined {
  for (let depth = 0; id !== undefined && depth < 20; depth++) {
    const s = styles.get(id);
    if (s?.[key] !== undefined) return s[key];
    id = s?.basedOn;
  }
  return undefined;
}

function readLists(xml: string | undefined): Lists {
  const out: Lists = { levels: new Map(), lists: new Map() };
  let depths: Map<number, Level> | null = null, level: Level | null = null;
  let list: { of: string; restart: Map<number, number> } | null = null, at = 0, abstract = '';
  // A list can be described by a list style instead: one side names it, the other defines it.
  const uses = new Map<string, string>(), defines = new Map<string, string>();
  if (xml) readXml(xml, {
    open(t) {
      const v = t.attr('w:val') ?? '';
      if (t.name === 'w:abstractNum') { depths = new Map(); abstract = t.attr('w:abstractNumId') ?? ''; out.levels.set(abstract, depths); }
      if (depths && t.name === 'w:numStyleLink') uses.set(abstract, v);
      if (depths && t.name === 'w:styleLink') defines.set(v, abstract);
      if (t.name === 'w:lvl' && depths) { level = { format: 'decimal', text: '', start: 1 }; depths.set(Number(t.attr('w:ilvl')), level); }
      if (level && t.name === 'w:start') level.start = Number(v) || 0;
      if (level && t.name === 'w:numFmt') level.format = v;
      if (level && t.name === 'w:lvlText') level.text = v.length <= MAX_NUMBER_TEXT ? v : '';
      if (t.name === 'w:num') { list = { of: '', restart: new Map() }; out.lists.set(t.attr('w:numId') ?? '', list); }
      if (list && t.name === 'w:abstractNumId') list.of = v;
      if (t.name === 'w:lvlOverride') at = Number(t.attr('w:ilvl'));
      if (list && t.name === 'w:startOverride') list.restart.set(at, Number(v) || 0);
    },
    close(name) {
      if (name === 'w:abstractNum') depths = null;
      if (name === 'w:lvl') level = null;
      if (name === 'w:num') list = null;
    },
  });
  for (const l of out.lists.values()) l.of = defines.get(uses.get(l.of) ?? '') ?? l.of;
  return out;
}

function roman(n: number): string {
  if (n < 1 || n > 3999) return String(n);
  let out = '';
  for (const [value, mark] of [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']] as const) {
    while (n >= value) { out += mark; n -= value; }
  }
  return out;
}
/** 1 is a, 26 is z, 27 is aa, 28 is bb: how Word counts with letters. */
const letters = (n: number) => (n < 1 || n > 780 ? String(n) : String.fromCharCode(97 + ((n - 1) % 26)).repeat(Math.ceil(n / 26)));

function shown(n: number, format: string): string {
  if (format === 'lowerLetter') return letters(n);
  if (format === 'upperLetter') return letters(n).toUpperCase();
  if (format === 'lowerRoman') return roman(n);
  if (format === 'upperRoman') return roman(n).toUpperCase();
  return String(n);
}

/** Works out each list item's number, in the order the items appear. */
function listCounter({ levels, lists }: Lists) {
  const counts = new Map<string, number[]>();
  const started = new Set<string>();
  /** null: not a list. '': a bullet. Otherwise the number as Word shows it. */
  return (id: string | undefined, depth: number): string | null => {
    const list = id === undefined || id === '0' ? undefined : lists.get(id);
    if (!list) return id === undefined || id === '0' ? null : '';
    const depths = levels.get(list.of), level = depths?.get(depth);
    if (!level || level.format === 'bullet') return '';
    if (level.format === 'none') return null;
    const count = counts.get(list.of) ?? [];
    counts.set(list.of, count);
    if (!started.has(id!)) {
      started.add(id!);
      for (const [d, n] of list.restart) count[d] = n - 1;
    }
    count[depth] = (count[depth] ?? level.start - 1) + 1;
    count.length = depth + 1; // deeper lists start again
    return level.text.replace(/%([1-9])/g, (_, d) => {
      const l = depths!.get(d - 1);
      return shown(count[d - 1] ?? l?.start ?? 1, l?.format ?? 'decimal');
    }).trim();
  };
}

// ---------------------------------------------------------------- the document

/** Things a person may expect to find in the script but won't. */
interface LeftOut { contents?: true; footnotes?: true; comments?: true; hidden?: true; symbols?: true; equations?: true; embedded?: true; art?: true; changes?: true }

/** Old formats kept by tracked changes, and second copies of the same content. */
const SKIP = new Set(['w:pPrChange', 'w:rPrChange', 'w:tblPrChange', 'w:trPrChange', 'w:tcPrChange', 'w:sectPrChange', 'mc:Fallback', 'w:moveFrom', 'w:del', 'w:rt', 'm:oMath']);

function readBody(xml: string, styles: Map<string, Style>, leftOut: LeftOut): Item[] {
  const body: Item[] = [];
  const sinks: Item[][] = [body]; // the body, or the table cell or text box being read
  const tables: { rows: Item[][][]; header: boolean; span: number }[] = [];
  type Text = { bold: boolean; italic: boolean; mono: boolean; hidden: boolean; style?: string };
  const paras: { para: Para; text: Text | null; boxes: Item[] }[] = []; // a text box puts one inside another
  const fields: { empty?: boolean; contents?: boolean }[] = []; // Word's content controls
  let skip = 0, root = '', reading = false;

  const nest = () => { if (sinks.length > MAX_DEPTH) throw new DamagedFile(); sinks.push([]); };
  const sink = () => sinks[sinks.length - 1];
  const now = () => paras[paras.length - 1];
  const write = (s: string) => {
    const { para, text } = now() ?? {};
    if (!para || !s) return;
    if (text?.hidden) { if (s.trim()) leftOut.hidden = true; return; }
    const line = para.runs[para.runs.length - 1], last = line[line.length - 1];
    const bold = !!text?.bold, italic = !!text?.italic, mono = !!text?.mono;
    // Word often splits a word into pieces; join the ones that look the same.
    if (last && !!last.bold === bold && !!last.italic === italic && !!last.mono === mono) last.text += s;
    else line.push({ text: s, bold, italic, mono });
  };

  const open = (t: Tag) => {
    if (skip) { skip++; return; }
    const v = t.attr('w:val');
    const { para, text } = now() ?? {};
    root ||= t.name;
    if (SKIP.has(t.name)) {
      if (t.name === 'w:del' || t.name === 'w:moveFrom') leftOut.changes = true;
      if (t.name === 'm:oMath') leftOut.equations = true;
      skip = 1;
      return;
    }
    switch (t.name) {
      case 'w:p': paras.push({ para: { runs: [[]], breaks: new Set() }, text: null, boxes: [] }); break;
      case 'w:pStyle': if (para) para.style = v; break;
      case 'w:outlineLvl': if (para) para.outline = Number(v); break;
      case 'w:numId': if (para) para.list = v; break;
      case 'w:ilvl': if (para) para.level = Number(v); break;
      case 'w:pageBreakBefore': if (para && !off(v)) para.pageBreak = true; break;
      case 'w:r': if (para) now().text = {
        bold: !!inherited(styles, para.style, 'bold'), italic: !!inherited(styles, para.style, 'italic'), mono: false, hidden: false,
      }; break;
      case 'w:rStyle': if (text) {
        text.bold = inherited(styles, v, 'bold') ?? text.bold;
        text.italic = inherited(styles, v, 'italic') ?? text.italic;
      } break;
      case 'w:b': if (text) text.bold = !off(v); break;
      case 'w:i': if (text) text.italic = !off(v); break;
      case 'w:vanish': if (text) text.hidden = !off(v); break;
      case 'w:rFonts': if (text) text.mono = MONO.test(t.attr('w:ascii') ?? ''); break;
      case 'w:t': reading = true; break;
      case 'w:sym': {
        const code = parseInt(t.attr('w:char') ?? '', 16), font = SYMBOLS[(t.attr('w:font') ?? '').toLowerCase()];
        // Picture fonts use F000 to F0FF; anything else is an ordinary character.
        const known = code >= 0x100 && (code < 0xd800 || code > 0xf8ff) && code <= 0xffff ? String.fromCharCode(code) : font?.[(code & 0xff).toString(16)];
        if (known) write(known); else leftOut.symbols = true;
        break;
      }
      case 'w:sdt': fields.push({}); break;
      case 'w:showingPlcHdr': if (fields.length && !off(v)) fields[fields.length - 1].empty = true; break;
      case 'w:docPartGallery': if (fields.length && v === 'Table of Contents') fields[fields.length - 1].contents = true; break;
      case 'w:sdtContent': {
        const field = fields[fields.length - 1];
        if (field?.contents) leftOut.contents = true;
        if (field?.contents || field?.empty) skip = 1;
        break;
      }
      case 'w:tab': case 'w:ptab': if (text) write(' '); break;
      case 'w:noBreakHyphen': write('-'); break;
      case 'w:br': case 'w:cr':
        if (!para || !text) break;
        para.runs.push([]);
        if (t.attr('w:type') === 'page') para.breaks.add(para.runs.length - 1);
        break;
      case 'w:ins': leftOut.changes = true; break;
      case 'w:footnoteReference': case 'w:endnoteReference': leftOut.footnotes = true; break;
      case 'w:commentReference': leftOut.comments = true; break;
      case 'a:blip': case 'v:imagedata': case 'c:chart': case 'dgm:relIds':
        sink().push({ image: true });
        if (para) para.image = true;
        break;
      case 'w:altChunk': leftOut.embedded = true; break;
      case 'v:textpath': if (t.attr('string')?.trim()) leftOut.art = true; break;
      case 'w:txbxContent': nest(); break;
      case 'w:tbl': tables.push({ rows: [], header: false, span: 1 }); break;
      case 'w:tr': tables[tables.length - 1]?.rows.push([]); break;
      case 'w:tblHeader': { const table = tables[tables.length - 1]; if (table?.rows.length === 1 && !off(v)) table.header = true; break; }
      case 'w:gridSpan': if (tables.length) tables[tables.length - 1].span = Math.min(Number(v) || 1, 60); break;
      case 'w:gridBefore': { // the row starts further in
        const row = tables[tables.length - 1]?.rows.at(-1);
        for (let n = Math.min(Number(v) || 0, MAX_COLUMNS); row && n > 0 && row.length < MAX_COLUMNS; n--) row.push(COVERED);
        break;
      }
      case 'w:tc': nest(); break;
    }
  };
  const close = (name: string) => {
    if (skip) { skip--; return; }
    switch (name) {
      case 'w:p': { const done = paras.pop(); if (done) { sink().push({ para: done.para }); for (const b of done.boxes) sink().push(b); } break; }
      case 'w:r': if (now()) now().text = null; break;
      case 'w:t': reading = false; break;
      case 'w:sdt': fields.pop(); break;
      case 'w:txbxContent': { const box = sinks.pop()!, to = now()?.boxes ?? sink(); for (const b of box) to.push(b); break; }
      case 'w:tc': {
        const cell = sinks.pop()!, table = tables[tables.length - 1], row = table?.rows[table.rows.length - 1];
        if (row) { row.push(cell); for (; table.span > 1; table.span--) if (row.length < MAX_COLUMNS) row.push(COVERED); }
        break;
      }
      case 'w:tbl': { const table = tables.pop()!; sink().push({ table: table.rows, header: table.header }); break; }
    }
  };
  readXml(xml, { open, close, text: s => { if (reading && !skip) write(s); } });
  if (root !== 'w:document') throw new Error(NOT_WORD);
  return body;
}

const NOT_WORD = 'This is not a Word document.';

// ------------------------------------------------------- from Word to a script

const textOf = (line: Run[]) => line.map(r => r.text).join('').replace(/\s+/g, ' ').trim();
const HEADING_NAME = /^heading ([1-9])$/i;
const isFull = (line: Run[]) => !!textOf(line);

function toParts(items: Item[], styles: Map<string, Style>, lists: Lists, leftOut: LeftOut) {
  const parts: Part[] = [];
  const notes: string[] = [];
  const number = listCounter(lists);
  let title = '', subtitle = '', empty = 0;
  const divide = () => { if (parts.length) parts.push({ divider: true }); };

  const level = (p: Para): number | null => {
    const direct = p.outline ?? inherited(styles, p.style, 'outline');
    if (direct !== undefined) return direct < 9 ? direct + 1 : null; // 9 means ordinary text
    for (let id = p.style, depth = 0; id !== undefined && depth < 20; id = styles.get(id)?.basedOn, depth++) {
      const m = HEADING_NAME.exec(styles.get(id)?.name ?? '');
      if (m) return Number(m[1]);
    }
    return null;
  };
  const mark = (p: Para) => number(p.list ?? inherited(styles, p.style, 'list'), p.level ?? inherited(styles, p.style, 'level') ?? 0);

  /** Everything in a table cell, on one line. */
  const flat = (cell: Item[]): Run[] => cell.flatMap((item): Run[] => {
    if ('image' in item) { parts.push({ image: true }); return []; }
    if ('table' in item) return item.table.flat().flatMap(flat);
    const m = mark(item.para), line = item.para.runs.filter(isFull).flatMap(r => [...r, { text: ' ' }]);
    return line.length ? [{ text: m ? `${m} ` : '' }, ...line] : [];
  }).filter(r => r.text);
  const tidy = (runs: Run[]) => {
    const out: Run[] = [];
    for (const r of runs) {
      const last = out[out.length - 1];
      if (last && (!r.text.trim() || (!!last.bold === !!r.bold && !!last.italic === !!r.italic && !!last.mono === !!r.mono))) last.text += r.text;
      else out.push({ ...r });
    }
    for (const r of out) r.text = r.text.replace(/\s+/g, ' ');
    if (out.length) { out[0].text = out[0].text.trimStart(); out[out.length - 1].text = out[out.length - 1].text.trimEnd(); }
    return out.filter(r => r.text);
  };

  const add = (list: Item[]) => {
    for (const item of list) {
      if ('image' in item) { parts.push({ image: true }); continue; }
      if ('table' in item) { empty = 0; table(item.table, item.header); continue; }
      const p = item.para, lines = p.runs.filter(isFull), first = p.runs.findIndex(isFull), name = inherited(styles, p.style, 'name') ?? '';
      if (!lines.length) {
        if (p.pageBreak || p.breaks.size) divide();
        else if (p.image) empty = 0;
        else if (++empty === 2) divide();
        continue;
      }
      empty = 0;
      if (p.pageBreak || [...p.breaks].some(b => b <= first)) divide();
      if (/^toc (\d|heading)/i.test(name)) { leftOut.contents = true; continue; }
      const whole = textOf(p.runs.flatMap(l => [...l, { text: ' ' }]));
      if (/^title$/i.test(name) && !title) { title = whole; continue; }
      if (/^subtitle$/i.test(name) && !subtitle) { subtitle = whole; continue; }
      const heading = level(p), m = mark(p); // a numbered heading moves the numbers of the lists below it on
      // "Part 1:" is worth keeping in a section's name, "1." isn't.
      const inName = m && /\p{L}{2,}/u.test(m) && !/^[ivxlcdm]+[\s.):-]*$/i.test(m) ? `${m} ` : '';
      if (heading) { parts.push({ heading: inName + whole, level: heading }); continue; }
      let from = 0;
      if (m !== null) {
        from = [...p.breaks].find(b => b > first) ?? p.runs.length; // after a page break it is ordinary text
        const runs = tidy([{ text: m ? `${m} ` : '' }, ...p.runs.slice(0, from).filter(isFull).flatMap(l => [...l, { text: ' ' }])].filter(r => r.text));
        push({ type: 'bullet', runs, page: 0, numbered: !!m });
      }
      for (let i = from; i < p.runs.length; i++) {
        const line = p.runs[i];
        if (i > first && p.breaks.has(i)) divide();
        if (!isFull(line)) continue;
        const box = /^\s*([☐☑☒])\s*(?=\S)/.exec(line[0].text) ?? null;
        const runs = tidy(box ? [{ ...line[0], text: line[0].text.slice(box[0].length) }, ...line.slice(1)] : line);
        push(box ? { type: 'bullet', runs, page: 0, checkbox: true, checked: box[1] !== '☐' } : { type: 'para', runs, page: 0 });
      }
    }
  };
  const push = (block: Block) => parts.push({ block });

  const table = (rows: Item[][][], marked: boolean) => {
    if (rows.every(r => r.length <= 1)) { rows.forEach(r => r.forEach(add)); return; } // a box around text
    // One cell across the top is the table's title, not a heading for each column.
    let titles = 0;
    for (; titles < rows.length - 1 && rows[titles].includes(COVERED) && rows[titles].filter(c => c !== COVERED).length === 1; titles++) {
      const words = textOf(rows[titles].flatMap(flat));
      if (words) push({ type: 'table', page: 0, headers: [words], rows: [] });
    }
    if (titles) { rows = rows.slice(titles); marked = false; }
    const hasWords = (r: Run[][]) => r.some(c => c.length);
    const every = rows.map(r => {
      const row = r.map(c => tidy(flat(c)));
      return row.length <= MAX_COLUMNS ? row : [...row.slice(0, MAX_COLUMNS - 1), row.slice(MAX_COLUMNS - 1).flatMap(c => [...c, { text: ' ' }])];
    });
    const cells = every.filter(hasWords);
    if (!cells.length) return;
    if (!hasWords(every[0])) marked = false; // an empty heading row
    const first = cells[0], columns = cells.reduce((n, r) => Math.max(n, r.length), 0);
    const allBold = (r: Run[][]) => r.every(c => c.length && c.every(x => x.bold));
    const isHeader = marked || (allBold(first) && cells.length > 1 && !allBold(cells[1])) || isPlanHeader(first.map(textOf));
    push({
      type: 'table', page: 0,
      headers: Array.from({ length: columns }, (_, i) => (isHeader ? textOf(first[i] ?? []) : '')),
      rows: isHeader ? cells.slice(1) : cells,
    });
  };
  add(items);

  // Many people only make their headings bold.
  const isBoldLine = (p: Part) => 'block' in p && p.block.type === 'para' && p.block.runs.every(r => r.bold)
    && textOf(p.block.runs).split(' ').length <= 12 && !/[.!?,;:…]["'”’)]*$/.test(textOf(p.block.runs));
  let out = parts;
  if (!parts.some(p => 'heading' in p) && parts.some(isBoldLine) && parts.some(p => 'block' in p && !isBoldLine(p))) {
    out = parts.map(p => ('block' in p && p.block.type === 'para' && isBoldLine(p) ? { heading: textOf(p.block.runs), level: 1 } : p));
    notes.push('The document has no heading styles, so short bold lines were used as headings. Rename, merge or split them as needed.');
  }

  if (subtitle) notes.push(`The subtitle “${subtitle}” was left out of the script.`);
  if (leftOut.contents) notes.push('The table of contents was left out.');
  const missing = [leftOut.hidden && 'hidden text', leftOut.footnotes && 'footnotes', leftOut.comments && 'comments', leftOut.symbols && 'symbols', leftOut.equations && 'equations', leftOut.embedded && 'embedded documents', leftOut.art && 'decorative text'].filter(Boolean);
  if (missing.length) notes.push(`These were left out: ${missing.join(', ')}. Check whether you need them.`);
  if (leftOut.changes) notes.push('The document has tracked changes. Suggested additions are in the script and suggested deletions are not. Check the wording.');
  return { parts: out, title, notes };
}

export function importDocx(bytes: Uint8Array, fileName: string): Demo {
  try { return makeScript(bytes, fileName); }
  // Tables inside tables, thousands deep: no real document has them.
  catch (e) { throw e instanceof RangeError ? new DamagedFile() : e; }
}

function makeScript(bytes: Uint8Array, fileName: string): Demo {
  const main = links(readParts(bytes, ['_rels/.rels']).get('_rels/.rels'), '').get('officeDocument');
  if (!main) throw new Error(NOT_WORD);
  const slash = main.lastIndexOf('/') + 1, folder = main.slice(0, slash);
  const relsName = `${folder}_rels/${main.slice(slash)}.rels`;
  const files = readParts(bytes, [main, relsName]);
  const document = files.get(main);
  if (document === undefined) throw new Error(NOT_WORD);
  const other = links(files.get(relsName), folder);
  const stylesName = other.get('styles') ?? '', listsName = other.get('numbering') ?? '';
  const more = readParts(bytes, [stylesName, listsName]);

  const leftOut: LeftOut = {};
  const styles = readStyles(more.get(stylesName));
  const items = readBody(document, styles, leftOut);
  const { parts, title, notes } = toParts(items, styles, readLists(more.get(listsName)), leftOut);
  if (!parts.length && title) parts.push({ heading: title, level: 1 });
  const st = sectionsFrom(parts, title || undefined);
  if (!st.sections.length) throw new Error('There is no text in this file.');
  return buildDemo({ ...st, notes }, { kind: 'word', fileName, sizeBytes: bytes.length, pageCount: 0, ocrUsed: false, images: new Map() });
}
