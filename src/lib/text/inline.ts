// Bold, italic, code, links and images inside a line of Markdown.
//
// Marks that don't pair up stay as they were typed, and HTML is left as plain
// text (it is escaped later). Every step looks at each character a limited
// number of times, so a damaged file can't hang the app.

import type { Run } from '../pdf/layout';

/** How deep brackets may go inside an address. Also keeps the search for its end short. */
const MAX_DEPTH = 32;
const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };

interface Mark { ch: string; left: number; opens: boolean; closes: boolean }
interface Token { text: string; mono?: boolean; mark?: Mark }

/** The end of a link's address, starting at its "(", or -1 if it isn't one. */
function linkEnd(s: string, start: number): number {
  let i = start + 1, depth = 0;
  const skip = () => { while (i < s.length && /\s/.test(s[i])) i++; };
  skip();
  for (; i < s.length && !/\s/.test(s[i]); i++) {
    if (s[i] === '(') { if (++depth > MAX_DEPTH) return -1; }
    else if (s[i] === ')' && depth-- === 0) return i + 1;
  }
  skip();
  if (s[i] === ')') return i + 1;
  if (s[i] !== '"' && s[i] !== "'") return -1; // words in brackets, not an address
  const close = s.indexOf(s[i], i + 1);
  if (close < 0) return -1;
  i = close + 1;
  skip();
  return s[i] === ')' ? i + 1 : -1;
}

/** How a link's name is compared: "[The  Guide]" and "[the guide]" are the same. */
export const linkName = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
const MAX_NAME = 200;

/** `links` holds the names of the links whose address is elsewhere in the file. */
export function inlineRuns(source: string, links: Set<string>, onImage: () => void): Run[] {
  const s = source.replace(/<br\s?\/?>/gi, ' ').replace(/\s+/g, ' ').trim();

  // Where each length of backtick run occurs, to find the one that closes a code span.
  const ticks = new Map<number, number[]>();
  for (const m of s.matchAll(/`+/g)) { const at = ticks.get(m[0].length) ?? []; at.push(m.index); ticks.set(m[0].length, at); }
  const nextTick = new Map<number, number>();
  const closingTick = (length: number, after: number) => {
    const at = ticks.get(length) ?? [];
    let n = nextTick.get(length) ?? 0;
    while (n < at.length && at[n] < after) n++;
    nextTick.set(length, n);
    return at[n] ?? -1;
  };

  const tokens: Token[] = [];
  const brackets: { token: number; from: number }[] = []; // each open "[" or "![", and where its words start
  /** The end of a link named after its words, "[words][name]", "[name][]" or "[name]", or -1. */
  const namedLinkEnd = (from: number, close: number) => {
    const known = (a: number, b: number) => b - a <= MAX_NAME && links.has(linkName(s.slice(a, b)));
    if (s[close + 1] === '[') {
      const window = s.slice(close + 2, close + 3 + MAX_NAME), end = window.indexOf(']');
      if (end === 0 ? known(from, close) : end > 0 && links.has(linkName(window.slice(0, end)))) return close + 3 + end;
    }
    return known(from, close) ? close + 1 : -1;
  };
  let plain = '';
  const flush = () => { if (plain) { tokens.push({ text: plain }); plain = ''; } };

  for (let i = 0; i < s.length;) {
    const c = s[i];
    if (c === '\\' && /[!-/:-@[-`{-~]/.test(s[i + 1] ?? '')) { plain += s[i + 1]; i += 2; continue; }
    if (c === '&') {
      const entity = /^&(#39|[a-z]{2,4});/.exec(s.slice(i, i + 6))?.[0];
      if (entity && ENTITIES[entity]) { plain += ENTITIES[entity]; i += entity.length; continue; }
    }
    if (c === '`') {
      let end = i;
      while (s[end] === '`') end++;
      const close = closingTick(end - i, end);
      if (close < 0) { plain += s.slice(i, end); i = end; continue; }
      flush();
      tokens.push({ text: s.slice(end, close).trim(), mono: true });
      i = close + end - i;
      continue;
    }
    if (c === '[' || (c === '!' && s[i + 1] === '[')) {
      flush();
      const text = c === '[' ? '[' : '![';
      brackets.push({ token: tokens.length, from: i + text.length });
      tokens.push({ text });
      i += text.length;
      continue;
    }
    if (c === ']' && brackets.length) {
      const { token: open, from } = brackets.pop()!;
      let end = s[i + 1] === '(' ? linkEnd(s, i + 1) : -1;
      if (end < 0 && links.size) end = namedLinkEnd(from, i);
      if (end < 0) { plain += c; i++; continue; }
      flush();
      if (tokens[open].text === '![') { tokens.length = open; onImage(); }
      else tokens[open].text = '';
      i = end;
      continue;
    }
    if (c === '*' || c === '_') {
      let end = i;
      while (s[end] === c) end++;
      const before = s[i - 1] ?? ' ', after = s[end] ?? ' ';
      const space = /\s/, punctuation = /[\p{P}\p{S}]/u;
      const startsWord = !space.test(after) && (!punctuation.test(after) || space.test(before) || punctuation.test(before));
      const endsWord = !space.test(before) && (!punctuation.test(before) || space.test(after) || punctuation.test(after));
      flush();
      tokens.push({ text: '', mark: {
        ch: c, left: end - i,
        opens: startsWord && (c === '*' || !endsWord || punctuation.test(before)),
        closes: endsWord && (c === '*' || !startsWord || punctuation.test(after)),
      } });
      i = end;
      continue;
    }
    plain += c;
    i++;
  }
  flush();

  // Pair the marks: +1 where bold or italic starts, -1 where it ends.
  const bold = new Array<number>(tokens.length + 1).fill(0), italic = [...bold];
  const open: Record<string, number[]> = { '*': [], _: [] };
  tokens.forEach(({ mark }, i) => {
    if (!mark) return;
    const stack = open[mark.ch];
    while (mark.closes && mark.left && stack.length) {
      const from = stack[stack.length - 1], opener = tokens[from].mark!;
      const two = mark.left > 1 && opener.left > 1;
      const style = two ? bold : italic;
      style[from]++; style[i]--;
      opener.left -= two ? 2 : 1;
      mark.left -= two ? 2 : 1;
      if (!opener.left) stack.pop();
    }
    if (mark.left && mark.opens) stack.push(i);
  });

  const runs: Run[] = [];
  let b = 0, it = 0;
  tokens.forEach((t, i) => {
    b += bold[i]; it += italic[i];
    const text = t.mark ? t.mark.ch.repeat(t.mark.left) : t.text;
    if (!text) return;
    const last = runs[runs.length - 1];
    if (last && !!last.bold === b > 0 && !!last.italic === it > 0 && !!last.mono === !!t.mono) last.text += text;
    else runs.push({ text, bold: b > 0, italic: it > 0, mono: !!t.mono });
  });
  return runs;
}
