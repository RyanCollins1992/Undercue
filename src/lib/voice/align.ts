// Voice following: works out where the presenter is in the script from the
// words the speech recogniser hears. Pure and deterministic — unit tested.
//
// Design rules:
//   * It only ever moves the reading position inside the current section.
//     Changing section is always the presenter's decision.
//   * It needs several words in a row to agree before moving, so ad-libbing,
//     answering a question or a misheard word does not make it jump.
//   * Small skips (a sentence or two) are followed; large jumps need stronger
//     evidence; going backwards (re-reading) needs stronger evidence still.

const STOP = new Set(('a an and are as at be been but by can do does for from had has have he her his i if in into is it its ' +
  "it's just let's me my no not now of on or our so that that's the their them then there these they this those to up us " +
  'was we we\'re we\'ll what when where which who will with you your you\'re all also here how one out very').split(' '));

export interface Token {
  /** normalised word, e.g. "approves" */
  w: string;
  /** importance when matching: stop words count less */
  weight: number;
  /** numbers and symbols are positions only; they are never required to match */
  skip: boolean;
  /** character offsets in the original text */
  start: number;
  end: number;
}

export function normalise(word: string): string {
  return word.toLowerCase().replace(/[’‘`]/g, "'").replace(/^[^a-z0-9']+|[^a-z0-9']+$/g, '').replace(/'s$/, '');
}

export function tokenize(text: string): Token[] {
  const out: Token[] = [];
  const re = /[A-Za-z0-9’'][A-Za-z0-9’'.\-_/]*/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    // split compound tokens like "claimId" / "follow-up" / "2024.1" into speakable parts
    const raw = m[0].replace(/[.]+$/, '');
    const parts = raw.split(/[-_/]|(?<=[a-z])(?=[A-Z])|(?<=\d)\.(?=\d)/).filter(Boolean);
    let offset = m.index;
    for (const p of parts) {
      const idx = text.indexOf(p, offset);
      const w = normalise(p);
      offset = idx + p.length;
      if (!w) continue;
      const isNum = /^\d/.test(w);
      out.push({ w, weight: STOP.has(w) ? 0.35 : 1, skip: isNum, start: idx, end: idx + p.length });
    }
  }
  return out;
}

function stem(w: string) {
  return w.replace(/(ing|ed|es|s|ly)$/, '').replace(/e$/, '');
}

function lev(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      rowMin = Math.min(rowMin, cur[j]);
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/** Similarity of a heard word to a script word: 1 = same, 0.7 = close, 0 = different. */
export function similar(heard: string, script: string): number {
  if (heard === script) return 1;
  if (heard.length >= 3 && stem(heard) === stem(script)) return 0.9;
  if (script.length >= 5 && lev(heard, script, 1) <= 1) return 0.7;
  if (script.length >= 8 && lev(heard, script, 2) <= 2) return 0.6;
  return 0;
}

const MATCH_MIN = 0.55;
const GAP_HEARD = 0.55;    // a heard word not in the script (ad-lib / misrecognition)
const GAP_SCRIPT = 0.3;    // a script word the presenter skipped
const TAIL = 8;            // how many recent heard words to align

/**
 * Best local alignment of the heard tail against script ending exactly at
 * script index `end`, which must be a match. Returns the score (higher = better).
 */
function scoreEndingAt(heard: string[], tokens: Token[], end: number): number {
  const h = heard.slice(-TAIL);
  const lo = Math.max(0, end - TAIL * 3);
  const rows = h.length, cols = end - lo + 1;
  // dp[i][j]: best score aligning h[..i] with tokens[lo..lo+j], ending at both
  let prev = new Array<number>(cols + 1).fill(0);
  let best = -Infinity;
  for (let i = 1; i <= rows; i++) {
    const cur = new Array<number>(cols + 1).fill(0);
    for (let j = 1; j <= cols; j++) {
      const t = tokens[lo + j - 1];
      const sim = t.skip ? 0 : similar(h[i - 1], t.w);
      const diag = sim >= MATCH_MIN ? prev[j - 1] + sim * t.weight : -Infinity;
      const up = prev[j] - GAP_HEARD;                          // skip heard word
      const left = cur[j - 1] - (t.skip ? 0.02 : GAP_SCRIPT * t.weight); // skip script word
      cur[j] = Math.max(0, diag, up, left);
      if (j === cols && i >= rows - 1 && sim >= MATCH_MIN) best = Math.max(best, diag);
    }
    prev = cur;
  }
  return best;
}

export interface FollowUpdate { position: number; moved: boolean; score: number }

export class Follower {
  tokens: Token[];
  /** index of the last word the presenter has said (-1 = not started) */
  position = -1;
  private finals: string[] = [];
  private partial: string[] = [];
  /** final words heard since the position last moved (ad-libbing, questions, misrecognition) */
  private sinceMove = 0;

  constructor(text: string) {
    this.tokens = tokenize(text);
  }

  get length() { return this.tokens.length; }

  /** Words to give the recogniser as its vocabulary (improves accuracy). */
  vocabulary(): string[] {
    return [...new Set(this.tokens.filter(t => !t.skip && /^[a-z']+$/.test(t.w)).map(t => t.w))];
  }

  reset(position = -1) { this.position = position; this.finals = []; this.partial = []; this.sinceMove = 0; }

  /** Feed a partial (still changing) hypothesis for the current utterance. */
  partialResult(text: string): FollowUpdate { this.partial = words(text); return this.update(); }

  /** Feed a final result for an utterance. */
  finalResult(text: string): FollowUpdate {
    const w = words(text);
    this.finals = [...this.finals, ...w].slice(-TAIL * 2);
    this.partial = [];
    const u = this.update();
    if (!u.moved) this.sinceMove += w.length;
    return u;
  }

  /**
   * The presenter has been talking for a while without matching the script
   * (answering a question, an aside, or the recogniser cannot follow). The
   * position is held; it picks up again as soon as they return to the script.
   */
  offScript(): boolean { return this.position >= 0 && this.sinceMove >= 10; }

  /** The most recent words heard (for the "Undercue hears…" line). */
  heard(): string[] { return [...this.finals, ...this.partial].slice(-10); }

  private update(): FollowUpdate {
    const heard = [...this.finals, ...this.partial];
    if (heard.length < 2) return { position: this.position, moved: false, score: 0 };
    const n = this.tokens.length;
    const from = this.position + 1;
    let bestJ = -1, bestScore = -Infinity, bestRaw = 0;
    const consider = (j: number) => {
      if (this.tokens[j].skip) return;
      // a jump of more than a couple of words must end on a content word, not on
      // "the" / "and" — otherwise an aside like "the claim… the policy" pulls ahead
      if (j - from > 2 && this.tokens[j].weight < 1) return;
      const raw = scoreEndingAt(heard, this.tokens, j);
      if (raw === -Infinity) return;
      const dist = j - from;
      // evidence required grows with distance; going backwards needs the most
      const need = dist < -1 ? 3.2 : dist > 40 ? 3.6 : dist > 12 ? 2.6 : 1.8;
      if (raw < need) return;
      const adjusted = raw - Math.abs(dist) * 0.012;
      if (adjusted > bestScore) { bestScore = adjusted; bestJ = j; bestRaw = raw; }
    };
    for (let j = Math.max(0, from - 20); j < n; j++) consider(j);
    if (bestJ < 0 || bestJ === this.position) return { position: this.position, moved: false, score: bestRaw };
    // never move backwards by a single word (avoids flicker on repeated words)
    if (bestJ === this.position - 1) return { position: this.position, moved: false, score: bestRaw };
    this.position = bestJ;
    this.sinceMove = 0;
    return { position: bestJ, moved: true, score: bestRaw };
  }

  /** True when the presenter has reached the last few words of the section. */
  nearEnd(): boolean {
    const real = this.tokens.map((t, i) => (t.skip ? -1 : i)).filter(i => i >= 0);
    if (!real.length) return false;
    const lastReal = real[real.length - 1];
    const k = Math.min(4, Math.max(1, Math.floor(real.length * 0.06)));
    return this.position >= real[Math.max(0, real.length - 1 - k)] || this.position >= lastReal;
  }
}

function words(text: string): string[] {
  return text.split(/\s+/).filter(w => w && w !== '[unk]').map(normalise).filter(Boolean);
}
