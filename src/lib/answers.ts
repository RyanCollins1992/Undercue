// Quick answers: finds a line in the Reference sections. Plain word matching,
// on the presenter's own notes.
import type { Section } from '../model';

export interface Answer {
  /** index into the reference sections */
  section: number;
  title: string;
  /** the line that matched, or null for the section as a whole */
  text: string | null;
  /** which one, when several lines in the section have the same words */
  nth: number;
}

const ENTITY: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'" };
const LINE_TAG = 'p|li|h[1-6]|blockquote|ul|ol|div';
const LINE = new RegExp(`^</?(?:${LINE_TAG})\\b`, 'i');
const LINE_NAME = new RegExp(`^(?:${LINE_TAG})$`, 'i');
const tidy = (text: string) => text.replace(/\s+/g, ' ').trim();

/** Each paragraph, heading and list item, in the order the teleprompter shows them. */
export function blocksOf(s: Section): string[] {
  return [s.reminders, s.script, s.actions, s.points, s.transition].flatMap(html => {
    const lines = [''];
    for (const part of html.split(/(<[^<>]*>)/)) {
      if (!(part.startsWith('<') && part.endsWith('>'))) lines[lines.length - 1] += part;
      else if (LINE.test(part)) lines.push('');
      else if (/^<br\b/i.test(part)) lines[lines.length - 1] += ' ';
    }
    return lines.map(l => tidy(l.replace(/&(nbsp|amp|lt|gt|quot|#39|apos);/gi, (_, e: string) => ENTITY[e.toLowerCase()]))).filter(Boolean);
  });
}

/** The same lines on the page, split the same way, each with the element that holds it. */
export function linesIn(root: Element): { text: string; el: Element }[] {
  const lines = [{ text: '', el: root }];
  const read = (n: Node, holder: Element) => {
    if (n.nodeType === 3) { lines[lines.length - 1].text += (n as Text).data; return; }
    if (/^br$/i.test(n.nodeName)) { lines[lines.length - 1].text += ' '; return; }
    const own = n !== root && LINE_NAME.test(n.nodeName);
    if (own) lines.push({ text: '', el: n as Element });
    n.childNodes.forEach(c => read(c, own ? (n as Element) : holder));
    if (own) lines.push({ text: '', el: holder });
  };
  read(root, root);
  return lines.map(l => ({ ...l, text: tidy(l.text) })).filter(l => l.text);
}

const split = (text: string): string[] => text.match(/[\p{L}\p{N}]+/gu) ?? [];
const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const joined = (text: string) => plain(text).replace(/['’]/g, '');
/** "don't" can be found as "dont", and "l'eau" as "eau". */
const wordsOf = (text: string) => (/['’]/.test(text) ? [...split(plain(text)), ...split(joined(text))] : split(plain(text)));

/** The best matches for what was typed. Every word must match the start of a word. */
export function findAnswers(refs: Section[], query: string, max = 8): Answer[] {
  const typed = [...new Set(split(joined(query)))];
  if (!typed.length) return refs.map((s, section) => ({ section, title: s.title, text: null, nth: 0 }));
  const hits = (words: string[]) => typed.filter(q => words.some(w => w.startsWith(q)));
  const out: { a: Answer; score: number }[] = [];
  refs.forEach((s, section) => {
    const inTitle = hits(wordsOf(s.title));
    const add = (text: string | null, score: number, nth = 0) => out.push({ a: { section, title: s.title, text, nth }, score });
    const seen = new Map<string, number>();
    const count = (text: string) => { const nth = seen.get(text) ?? 0; seen.set(text, nth + 1); return nth; };
    if (inTitle.length === typed.length) add(null, 100);
    const lines = blocksOf(s).map(text => ({ text, nth: count(text), hit: hits(wordsOf(text)) })).filter(l => l.hit.length);
    const whole = lines.filter(l => new Set([...l.hit, ...inTitle]).size === typed.length);
    for (const l of whole) add(l.text, 50 + l.hit.length * 5 + (l.text.endsWith('?') ? 3 : 0), l.nth);
    // the words are all there, but not in one line: open it at the best one
    if (!whole.length && lines.length && new Set([...inTitle, ...lines.flatMap(l => l.hit)]).size === typed.length) {
      const best = lines.reduce((b, l) => (l.hit.length > b.hit.length ? l : b));
      add(best.text, 20, best.nth);
    }
  });
  return out.sort((x, y) => y.score - x.score).slice(0, max).map(x => x.a);
}
