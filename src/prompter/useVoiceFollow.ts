// Connects the speech engine and the follower to the teleprompter's script.
// Highlights the words already spoken, keeps the current line in view and
// reports when the presenter reaches the end of the section. It never changes
// section by itself.
import { RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Follower } from '../lib/voice/align';
import { VoiceEngine, type VoiceState } from '../lib/voice/engine';
import { scriptBlocks } from '../lib/condense';
import { PaceMeter, wordsBefore } from '../lib/readTime';

interface Options {
  body: RefObject<HTMLDivElement | null>;
  /** changes whenever the displayed script changes (section, mode, layout) */
  layoutKey: string;
  /** shared "user scrolled by hand until…" timestamp (performance.now()) */
  manualUntil: RefObject<number>;
  /** where the current line is kept, as a fraction of the text area height */
  readingLine?: number;
  /** microphone deviceId (undefined = system default) */
  micId?: string;
  /** an answer is on screen: keep listening, but don't move the text */
  hold?: boolean;
}

type HighlightRegistry = Map<string, unknown>;
const highlights = (): HighlightRegistry | null =>
  (typeof CSS !== 'undefined' && 'highlights' in CSS ? (CSS as unknown as { highlights: HighlightRegistry }).highlights : null);
const HighlightCtor = (globalThis as unknown as { Highlight?: new (...r: Range[]) => unknown }).Highlight;

export function useVoiceFollow({ body, layoutKey, manualUntil, readingLine = 0.3, micId, hold = false }: Options) {
  const [state, setState] = useState<VoiceState>('off');
  const [message, setMessage] = useState<string | undefined>();
  const [heard, setHeard] = useState<string[]>([]);
  const [level, setLevel] = useState(0);
  const [nearEnd, setNearEnd] = useState(false);
  const [paused, setPausedState] = useState(false);
  const pausedRef = useRef(false);
  const engine = useRef<VoiceEngine | null>(null);
  const follower = useRef<Follower | null>(null);
  const ranges = useRef<Range[]>([]);
  /** paragraph index of each script word (matches data-para in the short views) */
  const paraOf = useRef<number[]>([]);
  /** true when the full script is hidden and a short view (prompts / keywords) is shown */
  const condensed = useRef(false);
  const [offScript, setOffScript] = useState(false);
  const [wpm, setWpm] = useState(0);
  /** pace over the whole talk so far, once there is a minute of speech */
  const [talkPace, setTalkPace] = useState<number | null>(null);
  const meter = useRef(new PaceMeter());
  /** which word each recogniser token is in (it splits "follow-up" in two) */
  const wordOf = useRef<number[]>([]);
  const moves = useRef<{ t: number; pos: number }[]>([]);
  const lineRef = useRef(readingLine); lineRef.current = readingLine;
  const holdRef = useRef(hold); holdRef.current = hold;
  const micRef = useRef(micId); micRef.current = micId;
  const stateRef = useRef(state); stateRef.current = state;

  const paint = useCallback(() => {
    const f = follower.current, reg = highlights();
    if (holdRef.current) { clearPaint(); return; }
    if (!f || !reg || !HighlightCtor) return;
    const pos = f.position, rs = ranges.current;
    // one continuous range each, so punctuation between words is included
    const span = (a: number, b: number) => {
      if (a > b || !rs[a] || !rs[b]) return [];
      const r = document.createRange();
      try { r.setStart(rs[a].startContainer, rs[a].startOffset); r.setEnd(rs[b].endContainer, rs[b].endOffset); } catch { return []; }
      return [r];
    };
    reg.set('cue-spoken', new HighlightCtor(...span(0, pos)));
    reg.set('cue-next', new HighlightCtor(...span(pos + 1, Math.min(rs.length - 1, pos + 4))));
    markItems(body.current, pos < 0 ? -1 : paraOf.current[Math.min(paraOf.current.length - 1, pos + 1)] ?? -1);
  }, [body]);

  const clearPaint = () => { const reg = highlights(); reg?.delete('cue-spoken'); reg?.delete('cue-next'); markItems(body.current, -1); };

  const scrollToCurrent = useCallback(() => {
    const f = follower.current, el = body.current;
    if (!f || !el || performance.now() < (manualUntil.current ?? 0)) return;
    const idx = Math.min(ranges.current.length - 1, f.position + 1);
    let rect: DOMRect | undefined;
    if (condensed.current) {
      rect = el.querySelector(`[data-para="${paraOf.current[idx] ?? -1}"]`)?.getBoundingClientRect();
    } else {
      rect = (ranges.current[idx] ?? ranges.current[f.position])?.getBoundingClientRect();
    }
    if (!rect) return;
    const box = el.getBoundingClientRect();
    const target = el.scrollTop + (rect.top - box.top) - el.clientHeight * lineRef.current;
    if (Math.abs(target - el.scrollTop) > 6) el.scrollTo({ top: Math.max(0, target), behavior: 'smooth' });
  }, [body, manualUntil]);

  const onWords = useCallback((partial: boolean, text: string) => {
    const f = follower.current;
    if (!f || pausedRef.current || holdRef.current) return; // keep listening but do not follow
    const u = partial ? f.partialResult(text) : f.finalResult(text);
    setHeard(f.heard());
    setOffScript(f.offScript());
    if (u.moved) {
      paint(); scrollToCurrent(); setNearEnd(f.nearEnd());
      // speaking pace over the last 20 seconds (words of script per minute)
      const now = performance.now();
      const m = [...moves.current.filter(x => now - x.t < 20000), { t: now, pos: u.position }];
      moves.current = m;
      meter.current.add(now, wordOf.current[u.position] ?? 0); setTalkPace(meter.current.pace());
      const span = (now - m[0].t) / 1000;
      if (span >= 6) { const v = Math.round(((u.position - m[0].pos) / span) * 60); if (v > 0) setWpm(v); }
    }
  }, [paint, scrollToCurrent]);

  // Index the visible script whenever it changes: words → DOM ranges.
  useLayoutEffect(() => {
    const root = body.current?.querySelector<HTMLElement>('.sv-script');
    if (!root) { follower.current = null; ranges.current = []; paraOf.current = []; clearPaint(); return; }
    condensed.current = root.classList.contains('is-hidden');
    const blocks = scriptBlocks(root);
    const blockIndex = new Map(blocks.map((b, i) => [b, i]));
    const paraOfNode = (n: Node) => { for (let a = n.parentElement; a && a !== root; a = a.parentElement) { const i = blockIndex.get(a); if (i !== undefined) return i; } return -1; };
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      // action cues (▸ lines) are things to do, not words to say
      acceptNode: n => (n.parentElement?.closest('h3') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
    let text = '';
    const segs: { node: Text; start: number; para: number }[] = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      segs.push({ node: n as Text, start: text.length, para: paraOfNode(n) });
      text += (n as Text).data + ' ';
    }
    const prevPos = follower.current && follower.current.length ? follower.current.position : -1;
    const sameText = follower.current && (follower.current as Follower & { _text?: string })._text === text;
    const f = new Follower(text) as Follower & { _text?: string };
    f._text = text;
    if (sameText) f.position = prevPos; // layout change only (mode, font): keep place
    follower.current = f;
    const find = (offset: number) => {
      let lo = 0, hi = segs.length - 1;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (segs[mid].start <= offset) lo = mid; else hi = mid - 1; }
      return segs[lo];
    };
    const wordAt = wordsBefore(text);
    wordOf.current = f.tokens.map(t => wordAt(t.start));
    paraOf.current = f.tokens.map(t => find(t.start).para);
    ranges.current = f.tokens.map(t => {
      try {
        const a = find(t.start), b = find(t.end - 1);
        const r = document.createRange();
        r.setStart(a.node, Math.min(a.node.length, t.start - a.start));
        r.setEnd(b.node, Math.min(b.node.length, t.end - b.start));
        return r;
      } catch { return document.createRange(); }
    });
    if (!sameText) { meter.current.lift(); setNearEnd(false); setHeard([]); setOffScript(false); }
    if (stateRef.current === 'listening') {
      if (!sameText) engine.current?.setVocabulary(f.vocabulary());
      paint();
    } else clearPaint();
  }, [layoutKey, body, paint]);

  const start = useCallback(async () => {
    if (!engine.current) {
      engine.current = new VoiceEngine({
        onPartial: t => onWords(true, t),
        onFinal: t => onWords(false, t),
        onState: (s, m) => {
          setState(s); setMessage(m);
          if (s === 'listening') { paint(); return; }
          setLevel(0); clearPaint();
          // it stopped by itself (a lost microphone): the next start follows straight away, as after stop()
          if (s === 'error') { setNearEnd(false); pausedRef.current = false; setPausedState(false); }
        },
        onLevel: l => setLevel(prev => (Math.abs(prev - l) > 0.05 ? l : prev)),
      });
    }
    moves.current = []; meter.current.lift(); setWpm(0);
    await engine.current.start(follower.current?.vocabulary() ?? [], micRef.current);
  }, [onWords, paint]);

  const setPaused = useCallback((p: boolean) => {
    pausedRef.current = p;
    setPausedState(p);
    // forget what was heard while paused (e.g. answering a question) so it cannot cause a jump
    if (!p && follower.current) follower.current.reset(follower.current.position);
    setHeard([]); setOffScript(false); moves.current = []; meter.current.lift();
  }, []);
  const stop = useCallback(() => { engine.current?.stop(); setNearEnd(false); pausedRef.current = false; setPausedState(false); }, []);
  const toggle = useCallback(() => (stateRef.current === 'listening' || stateRef.current === 'loading' ? stop() : start()), [start, stop]);

  /** Measure the pace afresh, from another minute of speech. */
  const resetPace = useCallback(() => { meter.current = new PaceMeter(); setTalkPace(null); }, []);

  /** The word being read, to come back to later. */
  const position = useCallback(() => follower.current?.position ?? -1, []);

  /** Another text is shown: follow it from the top, or from an earlier `position()`. */
  const resetPosition = useCallback((from = -1) => { const f = follower.current; f?.reset(Math.min(from, f.length - 1)); setNearEnd(false); setHeard([]); setOffScript(false); moves.current = []; meter.current.lift(); paint(); }, [paint]);

  useEffect(() => () => { engine.current?.dispose(); clearPaint(); }, []);

  return { state, message, heard, level, nearEnd, paused, offScript, wpm, talkPace, setPaused, start, stop, toggle, position, resetPosition, resetPace };
}

/** Short views: mark the line being read and the lines already said. */
function markItems(body: HTMLElement | null, current: number) {
  body?.querySelectorAll<HTMLElement>('.sv-condensed > li[data-para]').forEach(li => {
    const p = Number(li.dataset.para);
    li.classList.toggle('is-current', current >= 0 && p === current);
    li.classList.toggle('is-spoken', current >= 0 && p < current);
  });
}
