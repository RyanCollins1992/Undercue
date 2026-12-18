// Turns positioned text fragments (from pdf.js or OCR) into lines and
// column segments. Pure functions — unit tested in tests/.

export interface Run { text: string; bold?: boolean; mono?: boolean; italic?: boolean }

/** A positioned text fragment. y is the baseline measured from the page top. */
export interface Frag {
  text: string;
  x: number;
  y: number;
  w: number;
  size: number;
  bold?: boolean;
  mono?: boolean;
  italic?: boolean;
}

/** Horizontally separate pieces of one line (e.g. table cells). */
export interface Segment { x: number; x2: number; runs: Run[] }

export interface Line {
  page: number;
  y: number;        // baseline
  x: number;
  x2: number;
  size: number;     // dominant font size
  segments: Segment[];
  /** visible fragments, left to right (used to split table cells by column) */
  frags: Frag[];
  gapBefore: number; // vertical distance from the previous line's baseline (0 at page top)
}

export interface PageLayout { page: number; width: number; height: number; lines: Line[]; images: number }

export const runsText = (runs: Run[]) => runs.map(r => r.text).join('');
export const lineText = (l: Line) => l.segments.map(s => runsText(s.runs)).join(' ').replace(/\s+/g, ' ').trim();
export const allBold = (runs: Run[]) => runs.filter(r => r.text.trim()).every(r => r.bold) && runs.some(r => r.text.trim());

function pushRun(runs: Run[], r: Run) {
  const last = runs[runs.length - 1];
  if (last && !!last.bold === !!r.bold && !!last.mono === !!r.mono && !!last.italic === !!r.italic) last.text += r.text;
  else runs.push({ ...r });
}

export function buildLines(page: number, frags: Frag[]): Line[] {
  const items = frags.filter(f => f.text.length > 0 && f.size > 0).sort((a, b) => a.y - b.y || a.x - b.x);
  const rows: Frag[][] = [];
  for (const f of items) {
    const row = rows.find(r => Math.abs(r[0].y - f.y) < Math.max(1.5, 0.35 * Math.min(r[0].size, f.size)));
    if (row) row.push(f); else rows.push([f]);
  }
  rows.sort((a, b) => a[0].y - b[0].y);

  const lines: Line[] = [];
  let prevY = 0;
  for (const row of rows) {
    const visible = row.filter(f => f.text.trim()).sort((a, b) => a.x - b.x);
    if (!visible.length) continue;
    const size = median(visible.map(f => f.size));
    const segments: Segment[] = [];
    let group: Frag[] = [];
    let prevEnd = -Infinity;
    const close = () => { if (group.length) segments.push({ x: group[0].x, x2: Math.max(...group.map(g => g.x + g.w)), runs: joinFrags(group) }); group = []; };
    for (const f of visible) {
      if (group.length && f.x - prevEnd > Math.max(1.3 * size, 9)) close();
      group.push(f);
      prevEnd = Math.max(prevEnd, f.x + f.w);
    }
    close();
    for (const s of segments) trimRuns(s.runs);
    const y = median(visible.map(f => f.y));
    lines.push({
      page, y, size, segments, frags: visible,
      x: segments[0].x,
      x2: segments[segments.length - 1].x2,
      gapBefore: lines.length ? y - prevY : 0,
    });
    prevY = y;
  }
  return lines;
}

/** Joins fragments into styled runs, inserting spaces where there is a visual gap. */
export function joinFrags(frags: Frag[]): Run[] {
  const runs: Run[] = [];
  let prevEnd = -Infinity;
  for (const f of frags) {
    const gap = f.x - prevEnd;
    if (runs.length && gap > 0.12 * f.size && !/\s$/.test(runsText(runs)) && !/^\s/.test(f.text)) {
      pushRun(runs, { text: ' ', bold: f.bold, mono: f.mono, italic: f.italic });
    }
    pushRun(runs, { text: f.text.replace(/\s+/g, ' '), bold: f.bold, mono: f.mono, italic: f.italic });
    prevEnd = f.x + f.w;
  }
  trimRuns(runs);
  return runs;
}

export function trimRuns(runs: Run[]) {
  while (runs.length && !runs[0].text.trim()) runs.shift();
  while (runs.length && !runs[runs.length - 1].text.trim()) runs.pop();
  if (runs.length) {
    runs[0].text = runs[0].text.replace(/^\s+/, '');
    runs[runs.length - 1].text = runs[runs.length - 1].text.replace(/\s+$/, '');
  }
}

function median(xs: number[]) {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] ?? 0;
}

/** Removes running headers/footers and bare page numbers. */
export function stripRepeated(pages: PageLayout[]): PageLayout[] {
  const norm = (t: string) => t.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();
  const isMargin = (l: Line, p: PageLayout) => l.y < p.height * 0.09 || l.y > p.height * 0.9;
  // key = normalised text + rounded vertical position; running headers sit at the same place on every page
  const key = (l: Line) => `${norm(lineText(l))}@${Math.round(l.y / 6)}`;
  const short = (l: Line) => lineText(l).split(/\s+/).length <= 10;
  const counts = new Map<string, number>();
  for (const p of pages) {
    const seen = new Set<string>();
    for (const l of p.lines) if (isMargin(l, p) && short(l)) seen.add(key(l));
    seen.forEach(k => counts.set(k, (counts.get(k) ?? 0) + 1));
  }
  const minRepeats = Math.max(2, Math.ceil(pages.length * 0.5));
  return pages.map(p => ({
    ...p,
    lines: p.lines.filter(l => {
      if (!isMargin(l, p)) return true;
      const t = lineText(l);
      if (/^(page\s*)?\d+(\s*(of|\/)\s*\d+)?$/i.test(t)) return false;
      return pages.length < 2 || !short(l) || (counts.get(key(l)) ?? 0) < minRepeats;
    }),
  })).map(p => {
    // recompute gaps after removal
    let prev = 0;
    p.lines.forEach((l, i) => { l.gapBefore = i ? l.y - prev : 0; prev = l.y; });
    return p;
  });
}
