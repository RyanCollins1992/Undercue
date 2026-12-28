// Finds the document title, section headings, paragraphs, list items and
// tables in laid-out lines. Pure and deterministic — no AI, no network.

import { allBold, Frag, joinFrags, Line, lineText, PageLayout, Run, runsText, trimRuns } from './layout';

export type Block =
  | { type: 'para'; runs: Run[]; page: number }
  | { type: 'bullet'; runs: Run[]; page: number; checkbox?: boolean; checked?: boolean; numbered?: boolean }
  | { type: 'subheading'; text: string; page: number }
  | { type: 'table'; headers: string[]; rows: Run[][][]; page: number };

export interface RawSection {
  title: string;
  page: number;
  blocks: Block[];
  pages: number[];
  /** true when this section is the text before the first heading */
  preamble?: boolean;
  /** images left out of a text file (PDF images are counted by page) */
  images?: number;
  /** Set for a slide: its text. The blocks are then its speaker notes. */
  slideText?: Block[];
  /** a slide that is skipped when presenting */
  hidden?: boolean;
}

export interface Structured {
  title?: string;
  subtitle?: string;
  sections: RawSection[];
  /** How sections were found. 'pages' is the fallback for a PDF, 'dividers' for a text file. */
  method: 'headings' | 'pages' | 'dividers' | 'single';
  bodySize: number;
  /** what to tell the user about the file, such as something that was left out */
  notes?: string[];
}

const BULLET_RE = /^\s*([•●○◦▪▫■□◆◇➢➤►▶‣⁃∙·\u007f•‣⁃▪●–—-]|\(cid:\d+\))\s+/;
const CHECKBOX_RE = /^\s*(\[\s?[xX✓]?\s?\]|☐|☑|☒|❏|❑)\s*/;
const NUMBERED_RE = /^\s*(\d{1,2}[.)]|[a-hA-H][.)]|\(?[ivx]{1,4}\))\s+/;

const roundSize = (s: number) => Math.round(s * 2) / 2;

function bodySizeOf(pages: PageLayout[]): number {
  const weight = new Map<number, number>();
  for (const p of pages) for (const l of p.lines) {
    const k = roundSize(l.size);
    weight.set(k, (weight.get(k) ?? 0) + lineText(l).length);
  }
  let best = 10, bestW = -1;
  weight.forEach((w, k) => { if (w > bestW) { best = k; bestW = w; } });
  return best;
}

interface Cand { line: Line; idx: number; key: string; size: number; bold: boolean; text: string }

function isHeadingCandidate(l: Line, prev: Line | undefined, body: number): boolean {
  if (l.segments.length !== 1) return false;
  const text = lineText(l);
  const words = text.split(/\s+/).length;
  if (!text || words > 22 || text.length > 140) return false;
  if (/^[\d\s.,:;%/-]+$/.test(text)) return false; // bare numbers
  const bold = allBold(l.segments[0].runs);
  if (l.size >= body * 1.18) return true;
  // Same-size bold heading: must stand alone and not look like a sentence or label.
  if (bold && l.size >= body * 0.98 && words <= 12 && !/[.,:;]$/.test(text)) {
    const isolated = !prev || prev.page !== l.page || l.gapBefore > l.size * 1.9;
    return isolated && !BULLET_RE.test(text) && !CHECKBOX_RE.test(text);
  }
  return false;
}

export function structure(pagesIn: PageLayout[]): Structured {
  const pages = pagesIn;
  const body = bodySizeOf(pages);
  const lines: Line[] = pages.flatMap(p => p.lines);
  const gaps = lines.filter(l => l.gapBefore > 0 && l.gapBefore < l.size * 2.4).map(l => l.gapBefore / l.size).sort((a, b) => a - b);
  const gapRatio = gaps.length ? gaps[Math.floor(gaps.length * 0.25)] : 1.3; // typical line spacing ÷ font size (lower quartile)

  // 1. heading candidates, merging wrapped two-line headings
  const cands: Cand[] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!isHeadingCandidate(l, lines[i - 1], body)) continue;
    const bold = allBold(l.segments[0].runs);
    const key = `${roundSize(l.size)}|${bold ? 'b' : 'n'}`;
    const last = cands[cands.length - 1];
    if (last && last.idx === i - 1 && last.key === key && l.page === last.line.page && l.gapBefore < l.size * 1.6) {
      last.text += ' ' + lineText(l);
      (last as Cand & { extra?: number[] }).extra = [...((last as Cand & { extra?: number[] }).extra ?? []), i];
      continue;
    }
    cands.push({ line: l, idx: i, key, size: roundSize(l.size), bold, text: lineText(l) });
  }

  // 2. levels by size (desc), bold before regular
  const levels = [...new Set(cands.map(c => c.key))].sort((a, b) => {
    const [sa, ba] = a.split('|'); const [sb, bb] = b.split('|');
    return Number(sb) - Number(sa) || (ba === 'b' ? -1 : 1) - (bb === 'b' ? -1 : 1);
  });

  // Document title: a top-level heading used once, near the start of page 1.
  let title: string | undefined;
  let subtitle: string | undefined;
  let titleIdx = -1;
  const top = levels[0];
  if (top) {
    const tops = cands.filter(c => c.key === top);
    if (tops.length === 1 && tops[0].line.page === 1 && tops[0].idx <= 3) {
      title = tops[0].text;
      titleIdx = tops[0].idx;
      const next = lines[titleIdx + 1];
      if (next && next.page === 1 && next.segments.length === 1 && next.size < tops[0].line.size &&
          lineText(next).split(/\s+/).length <= 16 && next.size > body * 1.05) {
        subtitle = lineText(next);
      }
    }
  }

  const headingLevels = levels.filter(k => !(k === top && title));
  let sectionKey: string | undefined;
  for (const k of headingLevels) {
    const n = cands.filter(c => c.key === k && c.idx !== titleIdx).length;
    if (n >= 2) { sectionKey = k; break; }
  }
  if (!sectionKey && headingLevels.length) sectionKey = headingLevels[0];

  if (subtitle && cands.some(c => c.idx === titleIdx + 1 && c.key === sectionKey)) subtitle = undefined;
  const sectionCands = cands.filter(c => c.key === sectionKey && c.idx !== titleIdx && !(subtitle && c.idx === titleIdx + 1));
  const subKeys = new Set(sectionKey ? headingLevels.slice(headingLevels.indexOf(sectionKey) + 1) : []);
  const subCands = new Map(cands.filter(c => subKeys.has(c.key) && !(subtitle && c.idx === titleIdx + 1)).map(c => [c.idx, c]));
  const consumed = new Set<number>();
  for (const c of cands) for (const e of ((c as Cand & { extra?: number[] }).extra ?? [])) consumed.add(e);
  if (titleIdx >= 0) consumed.add(titleIdx);
  const subtitleIdx = subtitle ? titleIdx + 1 : -1;
  if (subtitleIdx >= 0) consumed.add(subtitleIdx);

  // 3. cut the line stream into sections
  const raw: RawSection[] = [];
  let method: Structured['method'] = 'headings';
  if (sectionCands.length >= 1) {
    const starts = sectionCands.map(c => c.idx);
    const pre = lines.slice(0, starts[0]).filter((_, i) => !consumed.has(i));
    const preIdx = lines.slice(0, starts[0]).map((_, i) => i).filter(i => !consumed.has(i));
    if (pre.length) raw.push({ title: 'Overview', page: pre[0].page, preamble: true, ...blocksFor(preIdx, lines, subCands, gapRatio) });
    sectionCands.forEach((c, n) => {
      const end = n + 1 < starts.length ? starts[n + 1] : lines.length;
      const idxs: number[] = [];
      for (let i = c.idx + 1; i < end; i++) if (!consumed.has(i)) idxs.push(i);
      raw.push({ title: c.text, page: c.line.page, ...blocksFor(idxs, lines, subCands, gapRatio) });
    });
  } else if (pages.length > 1) {
    method = 'pages';
    for (const p of pages) {
      const idxs = lines.map((l, i) => (l.page === p.page && !consumed.has(i) ? i : -1)).filter(i => i >= 0);
      if (idxs.length) raw.push({ title: `Page ${p.page}`, page: p.page, ...blocksFor(idxs, lines, subCands, gapRatio) });
    }
  } else {
    method = 'single';
    const idxs = lines.map((_, i) => i).filter(i => !consumed.has(i));
    raw.push({ title: title ?? 'Section 1', page: 1, ...blocksFor(idxs, lines, subCands, gapRatio) });
  }
  return { title, subtitle, sections: raw.filter(s => s.blocks.length || !s.preamble), method, bodySize: body };
}

// ---------------------------------------------------------------- blocks

function blocksFor(idxs: number[], lines: Line[], subs: Map<number, Cand>, gapRatio: number) {
  const blocks: Block[] = [];
  const pages = new Set<number>();
  let i = 0;
  while (i < idxs.length) {
    const l = lines[idxs[i]];
    pages.add(l.page);
    const sub = subs.get(idxs[i]);
    if (sub) { blocks.push({ type: 'subheading', text: sub.text, page: l.page }); i++; continue; }

    // table: a bold header line with 2+ separated cells
    if (isTableHeader(l)) {
      const { block, next } = readTable(idxs, i, lines, subs, gapRatio);
      if (block) { blocks.push(block); i = next; continue; }
    }

    // paragraph / list item
    const first = l;
    const runs: Run[] = l.segments.flatMap((s, si) => (si ? [{ text: ' — ' }, ...s.runs] : s.runs)).map(r => ({ ...r }));
    let text = runsText(runs);
    let type: 'para' | 'bullet' = 'para';
    let checkbox = false;
    if (CHECKBOX_RE.test(text)) { type = 'bullet'; checkbox = true; stripPrefix(runs, CHECKBOX_RE); }
    else if (BULLET_RE.test(text)) { type = 'bullet'; stripPrefix(runs, BULLET_RE); }
    else if (NUMBERED_RE.test(text) && !/^\s*\d{1,2}[.)]\s*$/.test(text)) { type = 'bullet'; }
    let j = i + 1;
    while (j < idxs.length) {
      const n = lines[idxs[j]];
      if (subs.has(idxs[j]) || isTableHeader(n)) break;
      if (n.page !== lines[idxs[j - 1]].page) {
        // page break: continue only if the previous line clearly runs on
        if (/[.:!?"”]$/.test(text.trim())) break;
      } else if (n.gapBefore > n.size * gapRatio * 1.18) break;
      else if (/[.!?:"”]$/.test(text.trim()) && n.gapBefore > n.size * 1.6) break;
      if (type === 'bullet' && n.x < first.x + 1) break; // list item text is indented past its bullet
      const nt = lineText(n);
      if (BULLET_RE.test(nt) || CHECKBOX_RE.test(nt) || NUMBERED_RE.test(nt)) break;
      if (startsWithLabel(n.segments[0].runs)) break;
      if (n.segments.length > 1 && first.segments.length === 1) break;
      const nr = n.segments.flatMap((s, si) => (si ? [{ text: ' — ' }, ...s.runs] : s.runs)).map(r => ({ ...r }));
      runs.push({ text: ' ' }, ...nr);
      text += ' ' + nt;
      pages.add(n.page);
      j++;
    }
    trimRuns(runs);
    const merged = mergeRuns(runs);
    if (runsText(merged).trim()) {
      blocks.push(type === 'bullet' ? { type, runs: merged, page: first.page, checkbox } : { type, runs: merged, page: first.page });
    }
    i = j;
  }
  return { blocks, pages: [...pages].sort((a, b) => a - b) };
}

function stripPrefix(runs: Run[], re: RegExp) {
  if (!runs.length) return;
  runs[0].text = runs[0].text.replace(re, '');
  if (!runs[0].text) runs.shift();
}

export function mergeRuns(runs: Run[]): Run[] {
  const out: Run[] = [];
  for (const r of runs) {
    if (!r.text) continue;
    const t = { ...r, text: r.text.replace(/\s+/g, ' ') };
    const last = out[out.length - 1];
    const ws = !t.text.trim();
    if (last && (ws || (!!last.bold === !!t.bold && !!last.mono === !!t.mono && !!last.italic === !!t.italic))) last.text += t.text;
    else out.push(t);
  }
  for (const r of out) r.text = r.text.replace(/ {2,}/g, ' ');
  return out;
}

/** "Say:", "Tech to mention:" … a short bold run ending with a colon. */
export const KNOWN_LABEL = /^(say|script|what to say|action|actions|do|step|note|notes|tip|reminder|remember|important|warning|transition|key points?|talking points?|key messages?|demo|show)$/i;

export function startsWithLabel(runs: Run[]): boolean {
  const first = runs.find(r => r.text.trim());
  if (!first) return false;
  const m = first.text.trim().match(/^(.{1,40}?):/);
  if (!m || m[1].split(/\s+/).length > 6) return false;
  return !!first.bold || KNOWN_LABEL.test(m[1].trim());
}

function isTableHeader(l: Line): boolean {
  if (l.segments.length < 2) return false;
  return l.segments.every(s => allBold(s.runs) && runsText(s.runs).trim().split(/\s+/).length <= 6);
}

function readTable(idxs: number[], start: number, lines: Line[], subs: Map<number, Cand>, gapRatio: number): { block: Block | null; next: number } {
  const head = lines[idxs[start]];
  const cols = head.segments.map(s => s.x);
  const headers = head.segments.map(s => runsText(s.runs).trim());
  const tol = 6;
  const colOf = (x: number) => {
    let c = -1;
    cols.forEach((cx, k) => { if (x >= cx - tol) c = k; });
    return c;
  };
  const rows: Run[][][] = [];
  let row: Run[][] | null = null;
  let i = start + 1;
  let prev = head;
  while (i < idxs.length) {
    const l = lines[idxs[i]];
    if (subs.has(idxs[i])) break;
    // every fragment must sit inside one column (a full-width paragraph ends the table)
    const fits = l.frags.every(f => {
      const c = colOf(f.x);
      if (c < 0) return false;
      const limit = c + 1 < cols.length ? cols[c + 1] + 2 : Infinity;
      return f.x + f.w <= limit;
    });
    if (!fits) break;
    if (l.page !== prev.page && isTableHeader(l)) { i++; prev = l; continue; } // repeated header on new page
    const newRow = !row || l.page !== prev.page || l.gapBefore > l.size * gapRatio * 1.3;
    if (newRow) { row = cols.map(() => []); rows.push(row); }
    const byCol = cols.map(() => [] as Frag[]);
    for (const f of l.frags) byCol[colOf(f.x)].push(f);
    byCol.forEach((fs, c) => {
      if (!fs.length) return;
      const cell = row![c];
      if (cell.length) cell.push({ text: ' ' });
      cell.push(...joinFrags(fs));
    });
    prev = l;
    i++;
  }
  if (!rows.length) return { block: null, next: start };
  return {
    block: { type: 'table', headers, rows: rows.map(r => r.map(c => { const m = mergeRuns(c); trimRuns(m); return m; })), page: head.page },
    next: i,
  };
}
