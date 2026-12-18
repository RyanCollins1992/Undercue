// Smart prompts and keywords: shorter views of the presenter's own script.
//
// Rules (deterministic — no AI, nothing invented):
//   * Every word shown comes from the script, in the same order.
//   * Smart prompts keep the opening of each paragraph: the first sentence,
//     cut at a natural pause if it is long, with leading filler removed.
//   * Keywords keep only names, numbers and the most distinctive words of
//     each paragraph (at most four), in script order.
//   * Action cues (▸ lines) are kept as they are: they say what to do.

const STOP = new Set(('a an and are as at be been being but by can could did do does doing for from had has have having he her hers him ' +
  'his how i if in into is it its itself just let me more most my no nor not now of off on once only or other our ours out over own ' +
  'same she should so some such than that the their theirs them then there these they this those through to too under until up very ' +
  'was we were what when where which while who whom why will with would you your yours yourself also get got going gonna here really ' +
  'thing things way well want wanted like make makes made see seen show shows look looks one two first next go goes take takes use used ' +
  'using lets let\'s we\'ll we\'re you\'ll you\'re it\'s that\'s there\'s i\'m i\'ll don\'t can\'t won\'t isn\'t').split(/\s+/));

/** Leading words that carry no meaning in a prompt ("So, now let's…"). */
const FILLER = /^(?:(?:let['’]s|lets|so|now|okay|ok|right|and|well|alright|then|next|first(?:ly)?|basically|essentially)\b[,\s]*)+/i;

const words = (s: string) => s.split(/\s+/).filter(Boolean);
const bare = (w: string) => w.toLowerCase().replace(/[’‘`]/g, "'").replace(/^[^a-z0-9']+|[^a-z0-9'%]+$/g, '');

/** The opening of a paragraph, short enough to glance at. */
export function promptOf(text: string, maxWords = 12): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const first = (clean.match(/^.+?[.!?](?=\s|$)/)?.[0] ?? clean).replace(FILLER, '');
  const ws = words(first);
  if (ws.length <= maxWords + 2) return capFirst(stripEnd(ws.join(' ')));
  // cut at the first natural pause after a few words
  for (let i = 4; i < Math.min(ws.length - 1, maxWords + 2); i++) {
    if (/[,;:—–]$/.test(ws[i])) return capFirst(stripEnd(ws.slice(0, i + 1).join(' '))) + '…';
  }
  return capFirst(stripEnd(ws.slice(0, maxWords).join(' '))) + '…';
}

/** The few words that identify what a paragraph is about. */
export function keywordsOf(text: string, max = 4): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const toks = words(clean);
  type Cand = { text: string; score: number; at: number };
  const cands: Cand[] = [];
  const sentenceStart = (i: number) => i === 0 || /[.!?:]["”’)]?$/.test(toks[i - 1]);
  for (let i = 0; i < toks.length; i++) {
    const raw = toks[i].replace(/^[("“‘']+|[)"”’'.,;:!?]+$/g, '');
    const b = bare(raw);
    if (!b) continue;
    const isNum = /\d/.test(raw);
    const isAcr = /^[A-Z][A-Z0-9&]{1,}$/.test(raw);
    const isCap = /^[A-Z][a-z]/.test(raw) && !sentenceStart(i) && !STOP.has(b);
    if (isNum || isAcr || isCap) {
      // join runs of names: "Riverside Book Club", "Harbour Station"
      let j = i, phrase = raw;
      while (j + 1 < toks.length && !/[.,;:!?]$/.test(toks[j])) {
        const nxt = toks[j + 1].replace(/[)"”’'.,;:!?]+$/g, '');
        if (/^[A-Z][A-Za-z0-9]*$/.test(nxt) || (isNum && /^(%|percent|minutes?|seconds?|days?|hours?|x)$/i.test(nxt))) { phrase += ' ' + nxt; j++; } else break;
      }
      cands.push({ text: phrase, score: isNum ? 3.2 : isAcr ? 3 : 2.6 + (j - i) * 0.3, at: i });
      i = j;
      continue;
    }
    if (STOP.has(b) || b.length < 5) continue;
    cands.push({ text: raw, score: 1 + Math.min(1.2, b.length / 10), at: i });
  }
  const seen = new Set<string>();
  const picked = cands
    .filter(c => { const k = c.text.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => b.score - a.score || a.at - b.at)
    .slice(0, max)
    .sort((a, b) => a.at - b.at);
  return picked.map(c => c.text);
}

function stripEnd(s: string) { return s.replace(/[,;:—–\s]+$/, ''); }
function capFirst(s: string) { return s ? s[0].toUpperCase() + s.slice(1) : s; }

// ------------------------------------------------------------ DOM side

/** Elements treated as one paragraph each (shared by display and voice following, so indices agree). */
const BLOCK = 'p,li,h1,h2,h3,h4,blockquote';

export function scriptBlocks(root: Element): Element[] {
  return Array.from(root.querySelectorAll(BLOCK)).filter(el => {
    for (let a = el.parentElement; a && a !== root; a = a.parentElement) if (a.matches(BLOCK)) return false;
    return true;
  });
}

export interface CondensedItem { para: number; cue: boolean; text: string }

/** Condensed items for a script given as (sanitised) HTML. Browser only (uses DOMParser). */
export function condenseHtml(html: string, density: 'prompts' | 'keywords'): CondensedItem[] {
  const doc = new DOMParser().parseFromString(`<div id="r">${html}</div>`, 'text/html');
  const root = doc.getElementById('r')!;
  const out: CondensedItem[] = [];
  scriptBlocks(root).forEach((el, para) => {
    const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (!text) return;
    const cue = el.tagName === 'H3';
    const shown = cue ? text : density === 'prompts' ? promptOf(text) : keywordsOf(text).join(' · ');
    if (shown) out.push({ para, cue, text: shown });
  });
  return out;
}
