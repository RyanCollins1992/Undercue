// Finds the title, sections, paragraphs, lists and tables in a plain text or
// Markdown file. Gives the same structure as the PDF reader, so both kinds of
// file become a script in the same way. No AI, no network.

import type { Run } from '../pdf/layout';
import type { Block, RawSection, Structured } from '../pdf/structure';
import { inlineRuns, linkName } from './inline';

type Part = { heading: string; level: number } | { divider: true } | { block: Block } | { image: true };

const HEADING = /^ {0,3}(#{1,6})(?=[ \t]|$)/;
const DIVIDER = /^ {0,3}([-*_=])(?:[ \t]*\1){2,}[ \t]*$/;
const UNDERLINE = /^ {0,3}(={2,}|-{2,})[ \t]*$/;
const QUOTE = /^(?: {0,3}>[ \t]?)+/;
const ITEM = /^([ \t]*)([-*+•]|\d{1,3}[.)])[ \t]+(?=\S)/;
const CHECKBOX = /^\[([ xX])\][ \t]+/;
/** What may be the address of a link, on a line of its own: "[1]: https://…" */
const LINK_ADDRESS = /^ {0,3}\[([^\]^][^\]]{0,199})\]:[ \t]*(\S+)(?:[ \t]+["'(].*)?$/;
const WEB_ADDRESS = /^<?(?:https?:|mailto:|data:|www\.)/i;

/** The marks that open a code block. A line with more of them after that is a sentence. */
const fenceOf = (line: string) => /^ {0,3}(?:(`{3,})[^`]*|(~{3,}).*)$/.exec(line)?.slice(1).find(Boolean) ?? '';
const endsFence = (line: string, fence: string) => /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line)?.[1].startsWith(fence) ?? false;

/** The names of links whose address is on a line of its own. A line such as
 *  "[Sam]: ...what?" only counts if a link in the file uses that name. */
function linkNames(lines: string[]): Set<string> {
  const used = new Set<string>();
  for (const line of lines) {
    for (const m of line.matchAll(/\]\[([^[\]]{1,200})\]/g)) used.add(linkName(m[1]));
    for (const m of line.matchAll(/\[([^[\]]{1,200})\]\[\]/g)) used.add(linkName(m[1]));
  }
  const names = new Set<string>();
  for (const line of lines) {
    const m = LINK_ADDRESS.exec(line);
    if (m && (WEB_ADDRESS.test(m[2]) || used.has(linkName(m[1])))) names.add(linkName(m[1]));
  }
  return names;
}

/** Removes the settings block some editors keep at the top of a Markdown file. */
function withoutSettings(lines: string[]): string[] {
  if (lines[0]?.trimEnd() !== '---' || !/^[\w-]+:(\s|$)/.test(lines[1] ?? '')) return lines;
  const end = lines.findIndex((l, i) => i > 0 && /^(---|\.\.\.)\s*$/.test(l));
  const settings = end > 0 && lines.slice(1, end).every(l => /^([\w-]+:(\s|$)|\s|- |#|$)/.test(l));
  return settings ? lines.slice(end + 1) : lines;
}

/** Removes <!-- comments -->, except inside code. */
function withoutComments(lines: string[]): string[] {
  const out: string[] = [];
  let fence = '', inComment = false;
  const lastEnd = lines.reduce((last, l, i) => (l.includes('-->') ? i : last), -1);
  lines.forEach((line, n) => {
    if (!inComment) {
      if (fence) { if (endsFence(line, fence)) fence = ''; out.push(line); return; }
      fence = fenceOf(line);
      if (fence) { out.push(line); return; }
    }
    let kept = '', at = 0, inCode = false;
    const lastTick = line.lastIndexOf('`');
    const continues = inComment;
    while (at < line.length) {
      if (inComment) {
        const end = line.indexOf('-->', at);
        if (end < 0) break;
        inComment = false;
        at = end + 3;
      } else {
        const start = line.indexOf('<!--', at);
        // A comment that never ends is kept as text rather than hiding the rest.
        if (start < 0 || (lastEnd <= n && line.indexOf('-->', start) < 0)) { kept += line.slice(at); break; }
        for (let i = at; i < start; i++) if (line[i] === '`') inCode = !inCode;
        kept += line.slice(at, start);
        at = start + 4;
        if (inCode && lastTick > start) kept += '<!--';
        else inComment = true;
      }
    }
    if (!continues) out.push(kept);
    else if (kept.trim()) out[out.length - 1] += ` ${kept.trimStart()}`;
  });
  return out;
}

function cells(line: string): string[] {
  const out: string[] = [];
  let cell = '';
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '\\' && line[i + 1] === '|') { cell += '|'; i++; }
    else if (line[i] === '|') { out.push(cell.trim()); cell = ''; }
    else cell += line[i];
  }
  out.push(cell.trim());
  if (!out[0]) out.shift();
  if (out.length && !out[out.length - 1]) out.pop();
  return out;
}

function readParts(text: string, markdown: boolean): { parts: Part[]; settingsLeftOut: boolean } {
  let lines = text.replace(/\r\n?|\f/g, '\n').split('\n');
  const all = lines.length;
  if (markdown) lines = withoutSettings(lines);
  const settingsLeftOut = lines.length < all;
  if (markdown) lines = withoutComments(lines);
  const links = markdown ? linkNames(lines) : new Set<string>();

  const parts: Part[] = [];
  const runs = (s: string): Run[] => (markdown
    ? inlineRuns(s, links, () => parts.push({ image: true }))
    : [{ text: s.replace(/\s+/g, ' ').trim() }]);
  const block = (b: Block) => parts.push({ block: b });

  // The paragraph or list item being read, one entry per line.
  let open: { lines: string[]; bullet?: { number: string; checkbox: boolean; checked: boolean } } | null = null;
  const close = () => {
    if (!open) return;
    const r = runs(`${open.bullet?.number ?? ''}${open.lines.join(' ')}`);
    if (r.some(x => x.text.trim())) {
      block(open.bullet ? { type: 'bullet', runs: r, page: 0, checkbox: open.bullet.checkbox, checked: open.bullet.checked, numbered: !!open.bullet.number } : { type: 'para', runs: r, page: 0 });
    }
    open = null;
  };

  const counters = new Map<number, { typed: number; shown: number }>(); // the last number, by indent
  let blanks = 0, quoted = false;
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    if (!line.trim()) {
      close();
      blanks++;
      if (!markdown && blanks === 2 && parts.length) parts.push({ divider: true });
      continue;
    }
    blanks = 0;

    if (markdown) {
      const inQuote = QUOTE.test(line);
      if (inQuote !== quoted) { if (inQuote) close(); quoted = inQuote; }
      line = line.replace(QUOTE, '');
      if (!line.trim()) { close(); continue; }

      const fence = fenceOf(line);
      if (fence) {
        close();
        // One word after the marks names the language; more than that is text.
        const after = line.trim().slice(fence.length).trim();
        if (/\s/.test(after)) block({ type: 'para', runs: [{ text: after, mono: true }], page: 0 });
        for (i++; i < lines.length; i++) {
          const code = inQuote ? lines[i].replace(QUOTE, '') : lines[i];
          if (endsFence(code, fence)) break;
          if (code.trim()) block({ type: 'para', runs: [{ text: code.trim(), mono: true }], page: 0 });
        }
        continue;
      }
      const address = LINK_ADDRESS.exec(line);
      if (address && links.has(linkName(address[1]))) { close(); continue; }
      if (line.includes('|') && lines[i + 1]?.includes('|')) {
        const headers = cells(line), rule = cells(lines[i + 1]);
        if (headers.length && headers.length === rule.length && rule.every(c => /^:?-+:?$/.test(c))) {
          close();
          const rows: Run[][][] = [];
          for (i += 2; i < lines.length && lines[i].trim() && lines[i].includes('|'); i++) {
            const row = cells(lines[i]);
            // Words past the last column are kept in it.
            if (row.length > headers.length) row.push(row.splice(headers.length - 1).join(' '));
            rows.push(headers.map((_, c) => runs(row[c] ?? '')));
          }
          i--;
          block({ type: 'table', headers: headers.map(h => runs(h).map(r => r.text).join('')), rows, page: 0 });
          continue;
        }
      }
    }

    const heading = HEADING.exec(line);
    if (heading) {
      close();
      counters.clear();
      let words = line.slice(heading[0].length).trim();
      let end = words.length;
      while (words[end - 1] === '#') end--;
      if (end === 0 || /\s/.test(words[end - 1])) words = words.slice(0, end);
      words = runs(words).map(r => r.text).join('').trim();
      if (words) parts.push({ heading: words, level: heading[1].length });
      continue;
    }

    // A short line with === or --- under it is a heading. In plain text it must
    // not end like a sentence, because there --- may only mean a pause.
    const underline = UNDERLINE.exec(line);
    if (underline && open && !open.bullet && open.lines.length === 1 && open.lines[0].length <= 100
      && (markdown || !/[.!?,;:…]["'”’)]*\s*$/.test(open.lines[0]))) {
      const words = runs(open.lines[0]).map(r => r.text).join('').trim();
      open = null;
      counters.clear();
      if (words) parts.push({ heading: words, level: underline[1][0] === '=' ? 1 : 2 });
      continue;
    }
    if (DIVIDER.test(line)) { close(); counters.clear(); parts.push({ divider: true }); continue; }

    const item = ITEM.exec(line);
    // "…back in / 1990. It was…" is a wrapped sentence, not a list.
    if (item && !(open && !open.bullet && /^\d/.test(item[2]) && parseInt(item[2], 10) !== 1)) {
      close();
      const indent = item[1].replace(/\t/g, '    ').length;
      for (const other of counters.keys()) if (other > indent) counters.delete(other);
      let number = '';
      if (/^\d/.test(item[2])) {
        // Markdown lists are often written 1. 1. 1. and count up when shown.
        const before = counters.get(indent), typed = parseInt(item[2], 10);
        const shown = markdown && before?.typed === typed ? before.shown + 1 : typed;
        counters.set(indent, { typed, shown });
        number = `${shown}${item[2].slice(-1)} `;
      } else counters.delete(indent);
      let rest = line.slice(item[0].length);
      const box = CHECKBOX.exec(rest);
      if (box) rest = rest.replace(CHECKBOX, '');
      open = { lines: [rest], bullet: { number, checkbox: !!box, checked: !!box && box[1] !== ' ' } };
      continue;
    }

    if (!open) {
      if (!/^\s/.test(line)) counters.clear();
      open = { lines: [line] };
    } else {
      // Plain text: join a line only if the one before it looks wrapped, so
      // that verses and one-line cues keep their own lines.
      const before = lines[i - 1].trimEnd();
      const wrapped = before.length >= 50 && before.length <= 100 && !/[.!?:;…]["'”’)]*$/.test(before);
      if (markdown || wrapped || (open.bullet && /^\s/.test(line))) open.lines.push(line);
      else { close(); open = { lines: [line] }; }
    }
    if (markdown && / {2}$|\\$/.test(line)) {
      open.lines.push(open.lines.pop()!.replace(/\\$/, ''));
      close();
    }
  }
  close();
  while (parts.length && 'divider' in parts[parts.length - 1]) parts.pop();
  return { parts, settingsLeftOut };
}

export function parseText(text: string, kind: 'text' | 'markdown'): Structured {
  const { parts, settingsLeftOut } = readParts(text, kind === 'markdown');
  const levels = parts.flatMap(p => ('heading' in p ? [p.level] : []));
  const sections: RawSection[] = [];
  let imagesBefore = 0; // a picture above the first section, such as a logo
  const start = (title: string, preamble = false) => {
    const s: RawSection = { title, page: 0, blocks: [], pages: [], preamble, images: imagesBefore };
    imagesBefore = 0;
    sections.push(s);
    return s;
  };
  const add = (s: RawSection, p: Part) => {
    if ('block' in p) s.blocks.push(p.block);
    else if ('image' in p) s.images = (s.images ?? 0) + 1;
  };

  if (!levels.length) {
    let next = true, dividers = false;
    for (const p of parts) {
      if ('divider' in p) { next = true; continue; }
      if (next) { dividers ||= sections.length > 0; start(`Section ${sections.length + 1}`); next = false; }
      add(sections[sections.length - 1], p);
    }
    return { sections: sections.filter(s => s.blocks.length || s.images), method: dividers ? 'dividers' : 'single', bodySize: 0, settingsLeftOut };
  }

  // One heading above all the others is the title; the next level down makes
  // the sections, and anything deeper is a smaller heading inside one.
  const highest = (list: number[]) => list.reduce((a, b) => Math.min(a, b));
  const top = highest(levels);
  const titled = levels[0] === top && levels.filter(l => l === top).length === 1;
  const lower = levels.filter(l => l > top);
  const sectionLevel = titled && lower.length ? highest(lower) : top;
  let title: string | undefined, current: RawSection | null = null, inSection = false;
  for (const p of parts) {
    if ('heading' in p) {
      if (titled && p.level === top) { title = p.heading; if (lower.length) continue; }
      if (p.level <= sectionLevel || !inSection) { current = start(p.heading); inSection = true; }
      else current!.blocks.push({ type: 'subheading', text: p.heading, page: 0 });
    } else if ('image' in p && !current) imagesBefore++;
    else if (!('divider' in p)) add(current ??= start('Overview', true), p);
  }
  return { title, sections, method: 'headings', bodySize: 0, settingsLeftOut };
}
