// Converts the structure found in a PDF, text or Markdown file into presenter sections.
//
// This is rule-based and deterministic. It reorganises the author's own words
// into Script / Actions / Key points / Reminders / Transition. It never adds
// product facts or claims: the only words it introduces are structural labels
// (e.g. "You should see:"). Anything it can't place confidently is flagged.

import type { Demo, ReviewFlag, Section, SectionKind, SourceKind } from '../../model';
import { SCHEMA_VERSION, uid } from '../../model';
import type { Run } from './layout';
import { runsText } from './layout';
import type { Block, RawSection, Structured } from './structure';
import { KNOWN_LABEL } from './structure';

type Bucket = 'script' | 'actions' | 'points' | 'reminders' | 'transition';
interface Item { kind: 'p' | 'li' | 'cue' | 'qa'; html: string; extra?: string }

// ------------------------------------------------------------------ html

export const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function runsHtml(runs: Run[]): string {
  return runs.map(r => {
    if (!r.text.trim()) return esc(r.text);
    const lead = r.text.match(/^\s*/)![0], trail = r.text.match(/\s*$/)![0];
    let h = esc(r.text.trim());
    if (r.mono) h = `<code>${h}</code>`;
    if (r.italic) h = `<em>${h}</em>`;
    if (r.bold) h = `<strong>${h}</strong>`;
    return (lead ? ' ' : '') + h + (trail ? ' ' : '');
  }).join('').replace(/<\/strong>(\s*)<strong>/g, '$1').replace(/ {2,}/g, ' ').trim();
}

function serialize(items: Item[]): string {
  let out = '';
  let list: string[] = [];
  const flush = () => { if (list.length) { out += `<ul>${list.join('')}</ul>`; list = []; } };
  for (const it of items) {
    if (it.kind === 'li') { list.push(`<li><p>${it.html}</p>${it.extra ? `<p>${it.extra}</p>` : ''}</li>`); continue; }
    flush();
    if (it.kind === 'cue') out += `<h3>${it.html}</h3>`;
    else out += `<p>${it.html}</p>`;
  }
  flush();
  return out;
}

// ------------------------------------------------------------- classifying

const ACTION_VERBS = /^(click|tap|press|open|close|navigate|go to|go back|switch|select|choose|pick|type|enter|paste|copy|show|demo|demonstrate|launch|start|stop|run|restart|log ?in|sign in|scroll|drag|drop|upload|download|create|submit|save|delete|change|set|toggle|turn|expand|collapse|hover|point to|highlight|refresh|reload|filter|search|sort|share|draft|approve|reject|wait|check that|tick|untick|load|import|export|zoom|minimi[sz]e|maximi[sz]e)\b/i;
const REMINDER_RE = /\b(remember|don'?t forget|do not forget|make sure|ensure|be sure|important|watch out|careful|caution|warning|avoid|never|must not|mustn'?t|note:)\b/i;
const TRANSITION_RE = /^(next,|now let'?s|let'?s (now )?(move|turn|look|switch|go)|moving on|that brings us|which brings us|this leads|with that,|so,? next|transition|before we move)/i;
const EXPLAIN_THAT = /^(explain|mention|say|state|stress|emphasi[sz]e|point out|highlight|note|tell (them|the audience)|remind (them|the audience))\s+that\s+/i;
const PLACEHOLDER_RE = /\b(TBC|TBD|TODO|to be confirmed|to be decided|XXX+|\?\?+|lorem ipsum)\b/i;
const FIGURE_RE = /\b(figure|fig\.|screenshot|diagram|image|chart|graph|illustration|table)\s*\d+/i;

function labelOf(runs: Run[]): { label: string; rest: Run[] } | null {
  const idx = runs.findIndex(r => r.text.trim());
  if (idx < 0) return null;
  // "**Say**: …" has its colon outside the bold.
  if (runs[idx].bold && !runs[idx].text.includes(':') && runs[idx + 1]?.text.startsWith(':')) {
    runs = runs.map((r, i) => (i === idx ? { ...r, text: `${r.text}:` } : i === idx + 1 ? { ...r, text: r.text.slice(1) } : r));
  }
  const first = runs[idx];
  const m = first.text.match(/^\s*(.{1,40}?):\s*/);
  if (!m || m[1].split(/\s+/).length > 6) return null;
  if (!first.bold && !KNOWN_LABEL.test(m[1].trim())) return null;
  const rest = runs.slice(idx).map(r => ({ ...r }));
  rest[0].text = rest[0].text.slice(m[0].length);
  if (!rest[0].text) rest.shift();
  return { label: m[1].trim(), rest };
}

function bucketForLabel(label: string): Bucket | 'say+points' {
  const l = label.toLowerCase();
  if (/^(say|script|what to say|speak|you say|talk track|wording)\b/.test(l)) return 'script';
  if (/(watch out|warning|caution|important|remember|forget|note|tip|beware|careful|heads up|check)/.test(l)) return 'reminders';
  if (/(transition|segue|bridge|next up|lead[- ]in)/.test(l)) return 'transition';
  if (/^(do|action|actions|click|step|steps|demo|show|setup|set up|prepare)\b/.test(l)) return 'actions';
  if (/(mention|to name|key|message|point|highlight|emphasi|limit|benefit|value|tech)/.test(l)) return 'say+points';
  return 'points';
}

/** Splits text into a lead-in and the longest quoted passage, if any. */
function splitQuote(runs: Run[]): { lead: Run[]; quote: Run[]; after: Run[] } | null {
  const text = runsText(runs);
  // Stops at the last closing mark: a search for one that isn't there is slow.
  const m = text.slice(0, Math.max(text.lastIndexOf('"'), text.lastIndexOf('”')) + 1).match(/["“]([^"”]{25,})["”]/);
  if (!m || m.index === undefined) return null;
  const start = m.index;
  const end = start + m[0].length;
  const slice = (a: number, b: number) => {
    const out: Run[] = []; let pos = 0;
    for (const r of runs) {
      const s = Math.max(a, pos), e = Math.min(b, pos + r.text.length);
      if (e > s) out.push({ ...r, text: r.text.slice(s - pos, e - pos) });
      pos += r.text.length;
    }
    return out;
  };
  return { lead: slice(0, start), quote: slice(start, end), after: slice(end, text.length) };
}

const box = (b: { checkbox?: boolean; checked?: boolean }) => (b.checked ? '☑ ' : b.checkbox ? '☐ ' : '');
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ---------------------------------------------------------------- headings

export function parseHeading(raw: string) {
  let title = raw.replace(/\s+/g, ' ').trim();
  let minutes: number | undefined;
  let suffix = '';
  // No real heading is this long, and a crafted one would take minutes.
  const dur = title.length > 500 ? null : title.match(/\(\s*(?:about|approx\.?|approximately|around|~|c\.)?\s*([\d.]+)\s*(?:[-–to]+\s*([\d.]+))?\s*(minutes?|mins?|m|seconds?|secs?|s)\b[^)]*\)/i);
  if (dur && dur.index !== undefined) {
    const n = parseFloat(dur[2] ?? dur[1]);
    minutes = /^s/i.test(dur[3]) ? Math.round((n / 60) * 10) / 10 : n;
    suffix = title.slice(dur.index + dur[0].length).replace(/^[\s.,;:–—-]+/, '').trim();
    title = title.slice(0, dur.index).trim().replace(/[\s.,;:–—-]+$/, '');
  }
  const optional = /\boptional\b/i.test(title);
  return { title, minutes, suffix, optional };
}

const TIME_AT_END = /\S\s*(\(\s*(?:about|approx\.?|approximately|around|~|c\.)?\s*(?:[\d.]+\s*[-–]\s*)?([\d.]+)\s*(minutes?|mins?|seconds?|secs?)\s*\))$/i;
/** A slide's title is ordinary text, such as "Growth (10 m users)", so only a time at the end counts. */
function parseSlideTitle(raw: string): ReturnType<typeof parseHeading> {
  const title = raw.replace(/\s+/g, ' ').trim(), m = title.length > 500 ? null : TIME_AT_END.exec(title);
  if (!m) return { title, minutes: undefined, suffix: '', optional: false };
  const n = parseFloat(m[2]);
  return { title: title.slice(0, -m[1].length).trim(), minutes: /^s/i.test(m[3]) ? Math.round((n / 60) * 10) / 10 : n, suffix: '', optional: false };
}

export function kindForTitle(title: string): SectionKind {
  const t = title.toLowerCase();
  if (/^(part|section|step|stage|phase|module|chapter|demo)\s*\d+/.test(t) || /^\d+[.)]?\s/.test(t)) return 'main';
  if (/(cheat ?sheet|tough questions|faq|frequently asked|glossary|appendix|checklist|if something goes wrong|troubleshoot|at a glance|reference|contents|contingenc|backup plan|before the demo|preparation|prep notes|overview of timings|q&a prep|anticipated questions|likely questions)/.test(t)) return 'reference';
  if (/^(intro|introduction|opening|welcome|kick-?off|agenda|overview|context|background)\b/.test(t)) return 'intro';
  if (/^(clos|conclu|wrap|summary|recap|close|questions|q ?& ?a|next steps|thank|final)/.test(t)) return 'conclusion';
  return 'main';
}

// --------------------------------------------------------------- sections

interface Ctx {
  explicitSay: boolean;
  /** what review notes call the file */
  file: 'PDF' | 'file';
  /** A text file without "Say:" lines is the speech itself: its words and lists
   *  stay in the script, in order, instead of being sorted into actions and notes. */
  asWritten: boolean;
  /** Whether any slide has speaker notes, so that one without can be pointed out. */
  someNotes?: boolean;
}

function convertSection(rs: RawSection, ctx: Ctx, images: Map<number, number>, flaggedPages: Set<number>): Section {
  const h = rs.preamble ? { title: rs.title, minutes: undefined, suffix: '', optional: false } : rs.slideText ? parseSlideTitle(rs.title) : parseHeading(rs.title);
  const b: Record<Bucket, Item[]> = { script: [], actions: [], points: [], reminders: [], transition: [] };
  const flags: ReviewFlag[] = [];
  const flag = (message: string, level: ReviewFlag['level'] = 'warn', page?: number) => flags.push({ id: uid(), message, level, page });

  // Text after the heading's duration, e.g. "Press Reset conversation first".
  if (h.suffix) b.reminders.push({ kind: 'li', html: `<strong>${esc(cap(h.suffix))}</strong>` });

  let listBucket: Bucket | null = null;
  let pendingSub: string | null = null;
  const setSub = (text: string) => { // one still waiting has nothing under it, but keeps its words
    if (pendingSub) b.points.push({ kind: 'p', html: `<strong>${esc(pendingSub)}</strong>` });
    pendingSub = text;
  };
  let tables = 0;
  const tablePages = new Set<number>();
  // PDFs keep their own, looser rule.
  const bucketOf = (label: string) => (ctx.file === 'file' && SAY.test(label) ? 'script' : bucketForLabel(label));
  const defaultNarrative: Bucket = ctx.explicitSay ? 'points' : 'script';
  const put = (bucket: Bucket, item: Item) => {
    if (pendingSub) { b[bucket].push({ kind: 'p', html: `<strong>${esc(pendingSub)}</strong>` }); pendingSub = null; }
    b[bucket].push(item);
  };

  const unconfirmed = (text: string, page?: number) => { if (PLACEHOLDER_RE.test(text)) flag(`The ${ctx.file} marks something as unconfirmed: “${clip(text)}”`, 'warn', page); };

  for (const blk of rs.slideText ?? []) {
    if (blk.type === 'table') { tables++; convertTable(blk, (_, item) => b.points.push(item), true, true); }
    else if (blk.type !== 'subheading') { unconfirmed(runsText(blk.runs)); b.points.push({ kind: 'li', html: runsHtml(blk.runs) }); }
  }
  for (const blk of rs.blocks) {
    if (blk.type === 'subheading' && ctx.asWritten) { put('script', { kind: 'cue', html: esc(blk.text) }); continue; }
    if (blk.type === 'subheading') { setSub(blk.text); listBucket = null; continue; }
    if (blk.type === 'table') { if (blk.rows.length || ctx.file === 'PDF') tables++; tablePages.add(blk.page); convertTable(blk, put, ctx.file === 'file'); listBucket = null; continue; }

    const text = runsText(blk.runs).trim();
    unconfirmed(text, blk.page || undefined);
    if (ctx.asWritten) {
      put('script', { kind: blk.type === 'bullet' && !blk.numbered ? 'li' : 'p', html: (blk.type === 'bullet' ? box(blk) : '') + runsHtml(blk.runs) });
      continue;
    }
    const fig = text.match(FIGURE_RE);
    if (fig) put('reminders', { kind: 'li', html: `Refer to ${esc(fig[0])} in the source ${ctx.file}${blk.page ? ` (page ${blk.page})` : ''}` });

    if (blk.type === 'bullet') {
      const lab = labelOf(blk.runs);
      if (lab) {
        const bk = bucketOf(lab.label);
        put(bk === 'say+points' ? 'points' : bk, { kind: 'li', html: runsHtml(blk.runs) });
        continue;
      }
      const bucket = listBucket ?? (blk.checkbox || ACTION_VERBS.test(text) ? 'actions' : REMINDER_RE.test(text) ? 'reminders' : 'points');
      put(bucket, { kind: 'li', html: box(blk) + runsHtml(blk.runs) });
      continue;
    }

    // paragraph
    listBucket = null;
    if (blk.runs.every(r => !r.text.trim() || r.bold) && text.split(/\s+/).length <= 8 && !/[.!?]$/.test(text)) {
      setSub(text.replace(/:$/, '')); // short bold line = sub-heading
      continue;
    }
    const lab = labelOf(blk.runs);
    if (lab) {
      const bk = bucketOf(lab.label);
      const restText = runsText(lab.rest).trim();
      if (!restText) { listBucket = bk === 'say+points' ? 'points' : bk; setSub(lab.label); continue; }
      if (bk === 'script') { put('script', { kind: 'p', html: runsHtml(unquote(lab.rest)) }); continue; }
      if (bk === 'say+points') {
        const q = splitQuote(lab.rest);
        if (q && runsText(q.lead).trim()) {
          put('points', { kind: 'li', html: `<strong>${esc(lab.label)}:</strong> ${runsHtml(trimRunsCopy(q.lead))}` });
          put('script', { kind: 'p', html: runsHtml(unquote(q.quote)) });
          if (/[\p{L}\p{N}]/u.test(runsText(q.after))) put('points', { kind: 'li', html: runsHtml(trimRunsCopy(q.after)) });
        } else if (q) {
          // the whole label is a line to say, e.g. Guardrail to name: "…"
          put('script', { kind: 'p', html: `<strong>${esc(lab.label)}:</strong> ${runsHtml(unquote(lab.rest))}` });
        } else put('points', { kind: 'li', html: runsHtml(blk.runs) });
        continue;
      }
      put(bk, { kind: bk === 'transition' ? 'p' : 'li', html: runsHtml(blk.runs) });
      continue;
    }
    const et = text.match(EXPLAIN_THAT);
    if (et) { put('script', { kind: 'p', html: esc(cap(text.slice(et[0].length))) }); continue; }
    if (/^["“]/.test(text) && /["”][.!?]?$/.test(text)) { put('script', { kind: 'p', html: runsHtml(unquote(blk.runs)) }); continue; }
    if (TRANSITION_RE.test(text)) { put('transition', { kind: 'p', html: runsHtml(blk.runs) }); continue; }
    if (ACTION_VERBS.test(text)) { put('actions', { kind: 'li', html: runsHtml(blk.runs) }); continue; }
    if (REMINDER_RE.test(text)) { put('reminders', { kind: 'li', html: runsHtml(blk.runs) }); continue; }
    put(defaultNarrative, { kind: defaultNarrative === 'script' ? 'p' : 'li', html: runsHtml(blk.runs) });
  }
  if (pendingSub) b.points.push({ kind: 'p', html: `<strong>${esc(pendingSub)}</strong>` });

  let kind = rs.preamble ? (ctx.explicitSay ? 'reference' : 'intro') : kindForTitle(h.title);
  if (rs.slideText && kind === 'reference') kind = 'main'; // every slide is shown, so none leaves the run-through

  if (tables) flag(`Converted ${tables} table${tables > 1 ? 's' : ''}${rs.pages.length && tablePages.size ? ` on page ${[...tablePages].join(', ')}` : ''} into notes. Check the rows lined up correctly.`, 'info');
  if (rs.images) flag(`${rs.images === 1 ? 'An image was' : `${rs.images} images were`} left out of this section. Check whether you need to refer to ${rs.images === 1 ? 'it' : 'them'}.`, 'info');
  for (const p of rs.pages) {
    const n = images.get(p) ?? 0;
    if (n && flaggedPages.has(p)) continue;
    flaggedPages.add(p);
    if (n) flag(`Page ${p} contains ${n === 1 ? 'an image' : `${n} images`} (screenshot, diagram or logo). Check whether you need to refer to it.`, 'info', p);
  }
  const words = Object.values(b).flat().map(i => i.html.replace(/<[^>]+>/g, ' ')).join(' ').split(/\s+/).filter(Boolean).length;
  if (rs.hidden) flag('This slide is hidden in PowerPoint, so it is marked as optional. Delete the section if you don’t need it.', 'info');
  if (rs.slideText) {
    if (!b.script.length && ctx.someNotes) flag(`This slide has no speaker notes, so there is nothing to say yet.${b.points.length ? ' Its text is in the key points.' : ''}`, 'info');
  } else if (kind !== 'reference') {
    if (words < (ctx.asWritten ? 1 : 12)) flag(`Very little content was found for this section. Check the ${ctx.file} or add your own notes.`);
    else if (!b.script.length) flag('No wording to say was found for this section. Your talking points are shown instead. You may want to write the script yourself.', 'info');
  }

  return {
    id: uid(),
    title: h.title || 'Untitled section',
    kind,
    optional: h.optional || rs.hidden || undefined,
    minutes: h.minutes,
    script: serialize(b.script),
    actions: serialize(b.actions),
    points: serialize(b.points),
    reminders: serialize(b.reminders),
    transition: serialize(b.transition),
    flags,
    pages: rs.pages,
  };
}

function trimRunsCopy(runs: Run[]): Run[] {
  const r = runs.map(x => ({ ...x }));
  if (r.length) { r[0].text = r[0].text.replace(/^\s+/, ''); r[r.length - 1].text = r[r.length - 1].text.replace(/\s+$/, ''); }
  return r.filter(x => x.text);
}

/** Removes the wrapping quotation marks around spoken text. */
function unquote(runs: Run[]): Run[] {
  const r = trimRunsCopy(runs);
  if (!r.length) return r;
  const t0 = r[0].text, tn = r[r.length - 1].text;
  if (/^["“]/.test(t0) && /["”][.!?]?$/.test(tn)) {
    r[0].text = t0.slice(1);
    r[r.length - 1].text = r[r.length - 1].text.replace(/["”]([.!?]?)$/, '$1');
  }
  return r.filter(x => x.text);
}

const clip = (s: string, n = 90) => (s.length > n ? s.slice(0, n - 1).replace(/[\ud800-\udbff]$/, '') + '…' : s);

// ------------------------------------------------------------------ tables

/** The exact names that make a file a plan, so that "Description" or "Speaker" doesn't. */
const SAY = /^(say|you say|say this|what to say|script|talk ?track|wording|narration)$/i;
const PLAN_HEADING = /^(do|actions?|you do|questions?|q|problem|issue|symptom|if you see)$/i;
const OTHER_PLAN_HEADING = /^(steps?|answers?|a|response|fix|solution|what to do|you should see|what you see|expected( result)?|result|how it works|why|explanation|details?|notes?)$/i;
/** Often beside a "Say" column, but shown with their cells like any other heading. */
const BESIDE_SAY = /^(slides?|visuals?|screen|on screen|time)$/i;
const isPlanWord = (h: string) => SAY.test(h) || PLAN_HEADING.test(h);
const isUsualHeading = (h: string) => isPlanWord(h) || OTHER_PLAN_HEADING.test(h);
/** Whether these are the column headings of a "Do / Say" or "Question / Answer"
 *  table. One such word isn't enough: "Script | Jane Smith" is a name and a value. */
export const isPlanHeader = (cells: string[]) => cells.every(Boolean) && cells.some(isPlanWord) && cells.filter(c => isUsualHeading(c) || BESIDE_SAY.test(c)).length > 1;

/** A longer heading is shown once, not with every row. */
const MAX_REPEATED_HEADING = 60;

type Role = 'action' | 'expect' | 'say' | 'explain' | 'question' | 'answer' | 'other';

function rolesOf(headers: string[]): Role[] {
  const hasQuestion = headers.some(x => /question|if you see|problem|issue|symptom|^q$/i.test(x));
  return headers.map(h => {
    const t = h.toLowerCase().trim();
    if (/question|if you see|problem|issue|symptom|^q$/.test(t)) return 'question';
    if (hasQuestion && /answer|response|do this|fix|solution|what to do|^a$/.test(t)) return 'answer';
    if (/^(do|action|actions|step|steps|what to do|click|instruction|task|you do)$/.test(t)) return 'action';
    if (/should see|expect|result|outcome|what you see|you'?ll see|on screen/.test(t)) return 'expect';
    // "Speaker notes" are words to say; "Speaker" is a person and "Description" isn't a script.
    if (/^say$|what to say|script(?!ion)|talk ?track|speak(?!ers?$|ers? names?$)|wording|say this|narration|you say/.test(t)) return 'say';
    if (/how it works|why|explanation|detail|notes?$|background|behind|context/.test(t)) return 'explain';
    return 'other';
  });
}

function convertTable(t: Extract<Block, { type: 'table' }>, put: (b: Bucket, i: Item) => void, withHeaders: boolean, plain = false) {
  const headers = t.headers.map(h => h.trim()), roles = rolesOf(headers);
  // In "Step | Action", Step is only the row's number.
  const manyActions = roles.filter(r => r === 'action').length > 1;
  const isNumber = roles.map((r, i) => r === 'action' && manyActions && /^steps?$/i.test(headers[i]));
  const col = (r: Role) => roles.findIndex((x, i) => x === r && !isNumber[i]);
  const [ACTION, EXPECT, SAYS, EXPLAIN, QUESTION] = (['action', 'expect', 'say', 'explain', 'question'] as const).map(col);
  const cell = (row: Run[][], i: number) => (i >= 0 && row[i] && runsText(row[i]).trim() ? row[i] : null);
  const isSteps = !plain && (ACTION >= 0 || SAYS >= 0);
  const isQA = !plain && !isSteps && QUESTION >= 0;

  // A table with only headings: they are its words.
  if (withHeaders && !t.rows.length) { put('points', { kind: 'li', html: headers.filter(Boolean).map(esc).join(' — ') }); return; }

  // A heading is shown with its cells. The usual ones of a plan aren't needed,
  // and one that is long, or has no cells to go with, is shown once, first.
  const withCells = headers.map((h, i) => {
    if (!h || (withHeaders && h.length > MAX_REPEATED_HEADING)) return false;
    if (isSteps) return ![ACTION, SAYS, EXPLAIN].includes(i);
    return withHeaders && (!isQA || (i !== QUESTION && !isUsualHeading(h)));
  });
  if (withHeaders) {
    const once = headers.filter((h, i) => h && !((isSteps || isQA) && isUsualHeading(h)) && !(withCells[i] && t.rows.some(r => cell(r, i))));
    if (once.length) put('points', { kind: 'li', html: once.map(esc).join(' — ') });
  }
  const em = (i: number, c: Run[]) => (withCells[i] ? `<em>${esc(headers[i])}:</em> ` : '') + runsHtml(c);
  const labelled = (i: number, html: string) => (withCells[i] ? `${esc(headers[i])}: ` : '') + html;
  const extra = roles.flatMap((r, i) => (r === 'other' || r === 'question' || r === 'answer' || i !== col(r) ? [i] : []));

  for (const row of t.rows) {
    if (isSteps) {
      const act = cell(row, ACTION), exp = cell(row, EXPECT), say = cell(row, SAYS), why = cell(row, EXPLAIN);
      if (act) {
        put('actions', { kind: 'li', html: runsHtml(act), extra: exp ? em(EXPECT, exp) : undefined });
        put('script', { kind: 'cue', html: esc(runsText(act).trim()) });
      } else if (exp) put('reminders', { kind: 'li', html: em(EXPECT, exp) });
      if (say) put('script', { kind: 'p', html: runsHtml(unquote(say)) });
      if (why) put('points', { kind: 'li', html: runsHtml(why) });
      // any other columns are kept as points so nothing is lost
      for (const i of extra) {
        const c = cell(row, i);
        if (c && !(isNumber[i] && /^\d*[.)]?$/.test(runsText(c).trim()))) put('points', { kind: 'li', html: em(i, c) });
      }
    } else if (isQA) {
      const q = cell(row, QUESTION);
      const rest = row.map((c, i) => (i !== QUESTION && runsText(c).trim() ? labelled(i, runsHtml(c)) : '')).filter(Boolean).join(' — ');
      if (q) put('points', { kind: 'li', html: `<strong>${runsHtml(q)}</strong>`, extra: rest || undefined });
      else if (rest) put('points', { kind: 'li', html: rest });
    } else {
      const strong = (html: string) => (html.startsWith('<strong>') ? html : `<strong>${html}</strong>`);
      const filled = row.flatMap((c, i) => (runsText(c).trim() ? [i] : []));
      if (!filled.length) continue;
      put('points', { kind: 'li', html: filled.map((i, n) => labelled(i, n ? runsHtml(row[i]) : strong(runsHtml(row[i])))).join(' — ') });
    }
  }
}

// ---------------------------------------------------------------- document

/** Whether the labels in a text, Markdown or Word file mark words to say. A speech
 *  may well have "**Say it with me:** …", so only exact labels count, and one
 *  "Script: Jane Smith" is about the talk: that needs a second sign of a plan. */
function labelsMakePlan(labels: { label: string; rest: Run[] }[]): boolean {
  const names = labels.map(l => l.label.toLowerCase());
  if (names.some(n => SAY.test(n) && /\bsay\b/.test(n))) return true;
  const unsure = labels.filter(l => SAY.test(l.label));
  return unsure.some(l => /^["“].*["”][.!?]?$/s.test(runsText(l.rest).trim()))
    || (unsure.length > 0 && names.some(n => /^(do|actions?|you do)$/.test(n)))
    || new Set(unsure.map(l => l.label.toLowerCase())).size < unsure.length;
}

export function buildDemo(st: Structured, opts: { kind?: SourceKind; fileName: string; sizeBytes: number; pageCount: number; ocrUsed: boolean; images: Map<number, number>; unreadablePages?: number[] }): Demo {
  const kind = opts.kind ?? 'pdf';
  const blocks = st.sections.flatMap(s => s.blocks);
  const labels = blocks.flatMap(b => (b.type === 'para' || b.type === 'bullet' ? labelOf(b.runs) ?? [] : []));
  // Speaker notes are the words to say, whatever they look like.
  const explicitSay = kind !== 'powerpoint' && ((kind === 'pdf' ? labels.some(l => bucketForLabel(l.label) === 'script') : labelsMakePlan(labels))
    || blocks.some(b => b.type === 'table' && (kind === 'pdf' ? rolesOf(b.headers).includes('say') : b.rows.length > 0 && b.headers.some(h => SAY.test(h.trim())))));
  const ctx: Ctx = { explicitSay, file: kind === 'pdf' ? 'PDF' : 'file', asWritten: kind !== 'pdf' && !explicitSay, someNotes: st.sections.some(s => s.slideText && s.blocks.length) };
  const flaggedPages = new Set<number>();
  const sections = st.sections.map(s => convertSection(s, ctx, opts.images, flaggedPages));

  const notes: ReviewFlag[] = [];
  if (opts.ocrUsed) notes.push({ id: uid(), level: 'warn', message: 'Some or all text was read with OCR (the PDF is scanned). Check names, numbers and product terms carefully. OCR cannot detect bold text or tables reliably.' });
  if (opts.unreadablePages?.length) notes.push({ id: uid(), level: 'warn', message: `No readable text on page ${opts.unreadablePages.join(', ')}. The page may be scanned and OCR could not read it. Check the PDF and add the content yourself.` });
  if (st.method === 'pages') notes.push({ id: uid(), level: 'warn', message: 'No clear section headings were found, so one section was created per page. Rename, merge or split them as needed.' });
  if (kind === 'powerpoint' && !ctx.someNotes) notes.push({ id: uid(), level: 'warn', message: 'No slide has speaker notes, so there is nothing to say yet. The text of each slide is in its key points.' });
  for (const message of st.notes ?? []) notes.push({ id: uid(), level: 'info', message });
  if (st.method === 'dividers') notes.push({ id: uid(), level: 'warn', message: `No headings were found, so a new section starts at each ${{ pdf: 'page', word: 'page break or larger gap', powerpoint: 'slide', text: 'larger gap or divider line', markdown: 'divider line' }[kind]}. Rename, merge or split them as needed.` });
  if (st.method === 'single') notes.push({ id: uid(), level: 'warn', message: 'No section headings were found, so everything is in one section. Use Split to divide it.' });
  if (!sections.some(s => s.kind !== 'reference')) sections.forEach(s => { s.kind = 'main'; });

  const generic = /^(demo(nstration)? plan|plan|presentation|agenda|script|notes|untitled|document)$/i;
  if (kind !== 'pdf' && st.title && generic.test(st.title.trim()) && !st.sections.some(s => s.title === st.title)) notes.push({ id: uid(), level: 'info', message: `The title “${st.title.trim()}” was left out because it could be any script. The file name is used instead.` });
  let name = st.title && !generic.test(st.title.trim()) ? st.title : undefined;
  if (!name && st.subtitle) name = st.subtitle.split(/[:–—|]/)[0].trim();
  if (!name) name = opts.fileName.replace(/\.(pdf|docx|pptx|txt|md|markdown)$/i, '').replace(/[-_]+/g, ' ').trim();

  const now = new Date().toISOString();
  return {
    schemaVersion: SCHEMA_VERSION,
    id: uid(),
    name: name || 'Untitled script',
    createdAt: now,
    updatedAt: now,
    source: { kind, fileName: opts.fileName, sizeBytes: opts.sizeBytes, pageCount: opts.pageCount, importedAt: now, ocrUsed: opts.ocrUsed },
    notes,
    sections,
  };
}
