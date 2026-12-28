// Makes a script from a PowerPoint presentation (.pptx): one section for each
// slide, with its speaker notes as the words to say and its text as key points.
// Follows the layout in ECMA-376, the published format.

import type { Demo } from '../../model';
import type { Run } from '../pdf/layout';
import { buildDemo } from '../pdf/script';
import type { Block, RawSection } from '../pdf/structure';
import { folderOf, links, relsOf } from './links';
import { letters, roman } from './numbers';
import { readXml, type Tag } from './xml';
import { DamagedFile, readParts } from './zip';

interface Para { lines: Run[][]; level?: number; bullet: boolean; number?: { type: string; start: number } }
interface Table { rows: Run[][][]; header: boolean }
/** A shape, picture, table or group. `place` is what the layout uses it for, such as "title". */
interface Shape { place: string; hidden: boolean; image: boolean; frame: boolean; inFrame: boolean; content: (Para | Table)[] }
interface LeftOut { hidden?: true; equations?: true }

const NOT_POWERPOINT = 'This is not a PowerPoint presentation.';
/** The same on every page, so not part of the talk. */
const FURNITURE = new Set(['sldImg', 'hdr', 'ftr', 'dt', 'sldNum']);
const SHAPES = new Set(['p:sp', 'p:pic', 'p:graphicFrame', 'p:grpSp', 'p:cxnSp', 'p:contentPart']);
/** More than PowerPoint allows. Stops a small file from making a huge table. */
const MAX_COLUMNS = 100;
/** Second copies of the same content, and animations. */
const SKIP = new Set(['mc:Fallback', 'm:oMath', 'p:timing', 'p:transition']);
const isOn = (v: string | undefined) => v === '1' || v === 'true';

/** The shapes of a slide or a notes page, in order. */
function readPage(xml: string, name: 'p:sld' | 'p:notes', leftOut: LeftOut): { shapes: Shape[]; hidden: boolean } {
  const shapes: Shape[] = [], open: Shape[] = [];
  let root = '', hidden = false, skip = 0, reading = false;
  let table: Table | null = null, cell: Run[] | null = null, cellNumber = counter(), para: Para | null = null;
  let look = { bold: false, italic: false };

  const start = (t: Tag) => {
    if (skip) { skip++; return; }
    if (!root) {
      root = t.name;
      if (root !== name) throw new DamagedFile();
      hidden = t.attr('show') === '0' || t.attr('show') === 'false';
    }
    if (SKIP.has(t.name)) {
      if (t.name === 'm:oMath') leftOut.equations = true;
      skip = 1;
      return;
    }
    const shape = open[open.length - 1];
    if (SHAPES.has(t.name)) {
      const next: Shape = { place: '', hidden: !!shape?.hidden, image: (t.name === 'p:pic' && !shape?.frame) || t.name === 'p:contentPart', frame: t.name === 'p:graphicFrame', inFrame: !!shape?.frame, content: [] };
      shapes.push(next);
      open.push(next);
      return;
    }
    switch (t.name) {
      case 'p:cNvPr': if (shape && isOn(t.attr('hidden'))) shape.hidden = true; break;
      case 'p:ph': if (shape) shape.place = t.attr('type') ?? ''; break;
      case 'c:chart': case 'cx:chart': case 'dgm:relIds': case 'p:oleObj': case 'am3d:model3d': case 'a:blip': if (shape && !shape.inFrame) shape.image = true; break;
      case 'a:tbl': if (shape) shape.content.push(table = { rows: [], header: false }); break;
      case 'a:tblPr': if (table) table.header = isOn(t.attr('firstRow')); break;
      case 'a:tr': table?.rows.push([]); break;
      case 'a:tc': table?.rows[table.rows.length - 1]?.push(cell = []); cellNumber = counter(); break;
      case 'a:p': para = { lines: [[]], bullet: false }; break;
      case 'a:pPr': if (para) para.level ??= Math.min(Math.max(Math.trunc(Number(t.attr('lvl'))) || 0, 0), 8); break;
      case 'a:buChar': if (para) para.bullet = true; break;
      case 'a:buBlip': if (para) para.bullet = true; skip = 1; break; // a picture as the bullet
      case 'a:buAutoNum': if (para) para.number = { type: t.attr('type') ?? '', start: Number(t.attr('startAt')) || 1 }; break;
      case 'a:r': look = { bold: false, italic: false }; break;
      case 'a:fld': // a slide number is not a word to say
        look = { bold: false, italic: false };
        if (t.attr('type') === 'slidenum') skip = 1;
        break;
      case 'a:rPr': look = { bold: isOn(t.attr('b')), italic: isOn(t.attr('i')) }; break;
      case 'a:t': reading = true; break;
      case 'a:br': para?.lines.push([]); break;
    }
  };
  const close = (tag: string) => {
    if (skip) { skip--; return; }
    if (SHAPES.has(tag)) { open.pop(); return; }
    if (tag === 'a:t') reading = false;
    else if (tag === 'a:tc') cell = null;
    else if (tag === 'a:tbl') table = null;
    else if (tag === 'a:p' && para) {
      const shape = open[open.length - 1], done = para;
      para = null;
      for (const r of done.lines.flat()) r.text = r.text.replace(/\s+/g, ' ');
      if (!done.lines.some(isFull)) return;
      if (shape?.hidden) leftOut.hidden = true;
      else if (cell) for (const r of [{ text: cellNumber(done) }, ...joined(done), { text: ' ' }]) cell.push(r);
      else shape?.content.push(done);
    }
  };
  const text = (s: string) => {
    if (!reading || skip || !para) return;
    const line = para.lines[para.lines.length - 1], last = line[line.length - 1];
    // PowerPoint often splits a word into pieces; join the ones that look the same.
    if (last && !!last.bold === look.bold && !!last.italic === look.italic) last.text += s;
    else line.push({ text: s, ...look });
  };
  readXml(xml, { open: start, close, text });
  return { shapes, hidden };
}

const wordsOf = (runs: Run[]) => runs.map(r => r.text).join('').replace(/\s+/g, ' ').trim();
const isFull = (runs: Run[]) => !!wordsOf(runs);
/** A paragraph on one line. */
const joined = (p: Para): Run[] => p.lines.filter(isFull).flatMap((l, i) => (i ? [{ text: ' ' }, ...l] : l));

/** Works out the numbers of a shape's lists, which the file doesn't hold. */
function counter() {
  let counts: { type: string; start: number; n: number }[] = [];
  return (p: Para): string => {
    const level = p.level ?? 0;
    counts = counts.slice(0, p.number ? level + 1 : level);
    if (!p.number) return '';
    const { type, start } = p.number, before = counts[level];
    const n = before?.type === type && before.start === start ? before.n + 1 : start;
    counts[level] = { type, start, n };
    const mark = /^alpha/.test(type) ? letters(n) : /^roman/.test(type) ? roman(n) : String(n);
    const cased = /^(alpha|roman)Uc/.test(type) ? mark.toUpperCase() : mark;
    if (/ParenBoth$/.test(type)) return `(${cased}) `;
    return cased + (/ParenR$/.test(type) ? ') ' : /Plain$/.test(type) ? ' ' : '. ');
  };
}

function tableBlock(t: Table): Block[] {
  const header = t.header && !!t.rows[0]?.some(isFull);
  const rows = t.rows.filter(r => r.some(isFull)) // words past the last column are kept in it
    .map(r => (r.length <= MAX_COLUMNS ? r : [...r.slice(0, MAX_COLUMNS - 1), r.slice(MAX_COLUMNS - 1).flat()]));
  if (!rows.length) return [];
  const width = rows.reduce((n, r) => Math.max(n, r.length), 0), first = header ? rows[0] : [];
  return [{ type: 'table', page: 0, headers: Array.from({ length: width }, (_, i) => wordsOf(first[i] ?? [])), rows: header ? rows.slice(1) : rows }];
}

/** The words of a notes page, as paragraphs and lists. */
function notesOf(shapes: Shape[]): Block[] {
  return shapes.filter(s => !FURNITURE.has(s.place)).flatMap(s => {
    const number = counter();
    return s.content.flatMap((c): Block[] => {
      if ('rows' in c) return tableBlock(c);
      const mark = number(c);
      if (mark) return [{ type: 'bullet', page: 0, numbered: true, runs: [{ text: mark }, ...joined(c)] }];
      if (c.bullet) return [{ type: 'bullet', page: 0, runs: joined(c) }];
      return c.lines.filter(isFull).map(runs => ({ type: 'para', page: 0, runs }));
    });
  });
}

export function importPptx(bytes: Uint8Array, fileName: string): Demo {
  const main = links(readParts(bytes, ['_rels/.rels']).get('_rels/.rels'), '').find(l => l.kind === 'officeDocument')?.path;
  if (!main) throw new Error(NOT_POWERPOINT);
  const files = readParts(bytes, [main, relsOf(main)]);
  const byId = new Map(links(files.get(relsOf(main)), folderOf(main)).map(l => [l.id, l.path]));

  // The order of the slides is in the presentation, not in their file names.
  const order = new Set<string>();
  let root = '';
  readXml(files.get(main) ?? '<none/>', {
    open(t) {
      root ||= t.name;
      if (t.name !== 'p:sldId') return;
      const path = byId.get(t.attr('r:id') ?? '');
      if (!path) throw new DamagedFile();
      order.add(path);
    },
    close() {},
  });
  if (root !== 'p:presentation') throw new Error(NOT_POWERPOINT);
  if (!order.size) throw new Error('There are no slides in this file.');

  const slides = [...order];
  const pages = readParts(bytes, slides.flatMap(s => [s, relsOf(s)]));
  const notesPath = new Map(slides.map(s => [s, links(pages.get(relsOf(s)), folderOf(s)).find(l => l.kind === 'notesSlide')?.path ?? '']));
  const notesNames = [...notesPath.values()].filter(Boolean);
  // One page of notes shared by many slides would be read many times.
  if (new Set(notesNames).size < notesNames.length) throw new DamagedFile();
  const notes = readParts(bytes, notesNames);

  const leftOut: LeftOut = {};
  let name: string | undefined;
  const sections = slides.map((path, i): RawSection => {
    const xml = pages.get(path);
    if (xml === undefined) throw new DamagedFile();
    const { shapes, hidden } = readPage(xml, 'p:sld', leftOut);
    let title = '';
    const slideText: Block[] = [];
    for (const s of shapes) {
      if (FURNITURE.has(s.place)) continue;
      if (!title && (s.place === 'title' || s.place === 'ctrTitle')) {
        title = s.content.flatMap(c => ('lines' in c ? wordsOf(joined(c)) : [])).join(' ');
        if (i === 0 && s.place === 'ctrTitle') name = title || undefined;
        if (title) continue;
      }
      const number = counter();
      for (const c of s.content) {
        if ('rows' in c) slideText.push(...tableBlock(c));
        else slideText.push({ type: 'bullet', page: 0, runs: [{ text: number(c) }, ...joined(c)] });
      }
    }
    const said = notes.get(notesPath.get(path)!);
    return {
      title: title || `Slide ${i + 1}`, page: i + 1, pages: [i + 1], hidden, slideText,
      images: shapes.filter(s => s.image && !s.hidden).length,
      blocks: said === undefined ? [] : notesOf(readPage(said, 'p:notes', leftOut).shapes),
    };
  });

  const missing = [leftOut.hidden && 'hidden text', leftOut.equations && 'equations'].filter(Boolean);
  const st = { title: name, sections, method: 'headings' as const, bodySize: 0, notes: missing.length ? [`These were left out: ${missing.join(', ')}. Check whether you need them.`] : [] };
  return buildDemo(st, { kind: 'powerpoint', fileName, sizeBytes: bytes.length, pageCount: slides.length, ocrUsed: false, images: new Map() });
}
