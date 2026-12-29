// How long a script takes to say, and whether the talk is running to time.
// Plain arithmetic on the script and the clock.
import type { Section } from '../model';

export const DEFAULT_PACE = 140;           // words a minute: an ordinary speaking pace
export const PACE_RANGE = { min: 80, max: 220 };

/** A pace that is safe to divide by, whatever the settings file says. */
export function usablePace(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return DEFAULT_PACE;
  return Math.max(PACE_RANGE.min, Math.min(PACE_RANGE.max, v));
}

const INLINE = /^<\/?(?:b|strong|i|em|u|s|mark|span|a|code|sub|sup)\b/i;

/** Words said aloud in a speaking script (HTML). Action cues (<h3>) are done, not said. */
export function wordsToSay(html: string): number {
  let text = '', cue = false;
  for (const part of html.split(/(<[^<>]*>)/)) {
    if (/^<\/?h3\b/i.test(part)) { cue = part[1] !== '/'; text += ' '; }
    else if (part.startsWith('<') && part.endsWith('>')) { if (!INLINE.test(part)) text += ' '; }
    else if (!cue) text += part;
  }
  return text.replace(/&(?:#39|apos);/gi, "'").replace(/&(?:nbsp|amp|lt|gt|quot|#\d{1,7});/gi, ' ').split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w)).length;
}

/** Estimated seconds to say a section. */
export const sectionSeconds = (s: Section, pace: number) => (wordsToSay(s.script) / usablePace(pace)) * 60;

/** "1 min 20 sec": rounded, because it is an estimate. Empty for nothing to say. */
export function sayTime(seconds: number): string {
  if (seconds <= 0) return '';
  if (seconds < 55) return `${Math.max(5, Math.round(seconds / 10) * 10 || 5)} sec`;
  if (seconds < 600) {
    const t = Math.round(seconds / 10) * 10, m = Math.floor(t / 60), s = t % 60;
    return s ? `${m} min ${s} sec` : `${m} min`;
  }
  const t = Math.round(seconds / 60), h = Math.floor(t / 60), m = t % 60;
  return h ? `${h} hr${m ? ` ${m} min` : ''}` : `${m} min`;
}

export interface TalkPlan {
  /** at least one section has planned minutes */
  planned: boolean;
  /** seconds into the talk at which each section should start */
  starts: number[];
  total: number;
}

const planned = (s: Section) => (s.minutes ?? 0) > 0;

/** Planned minutes where there are some, the estimate where there are none. */
export function planTalk(run: Section[], pace: number): TalkPlan {
  const starts: number[] = [];
  let total = 0;
  for (const s of run) { starts.push(total); total += planned(s) ? s.minutes! * 60 : sectionSeconds(s, pace); }
  return { planned: run.some(planned), starts, total };
}

interface Place { section: string; index: number; at: number }
/**
 * Where, and at what timer reading, the talk was started. It may be part-way through the script.
 * `back`: the presenter is before that section, and this is the earliest one they went to.
 */
export interface TalkStart extends Place { demo: string; back?: Place }

const startIndex = (start: Place, run: Section[]) => {
  const i = run.findIndex(s => s.id === start.section);
  return i >= 0 ? i : Math.min(start.index, Math.max(0, run.length - 1)); // its section was deleted
};

/**
 * The start to compare with, now that the presenter is at section `current`. Call it every second.
 * A moment in an earlier section is a look back: the start, and the time used, stay.
 * Going there in the first minute, or staying over a minute, means the talk starts from there.
 */
export function startOf(prev: TalkStart | null, demo: string, run: Section[], current: number, timer: number): TalkStart {
  const here: Place = { section: run[current]?.id ?? '', index: current, at: timer };
  if (prev?.demo !== demo) return { demo, ...here };
  if (current >= startIndex(prev, run)) return prev.back ? { ...prev, back: undefined } : prev;
  if (timer - prev.at <= 60) return { demo, ...here };
  if (!prev.back || current < startIndex(prev.back, run)) return { ...prev, back: here };
  return timer - prev.back.at > 60 ? { demo, ...prev.back } : prev;
}

const SLACK = 30;

export interface TalkClock {
  /** the timer reading at which the planned time runs out */
  limit: number;
  state: 'ok' | 'soon' | 'over';
  /** null when there is nothing to compare: no plan, or back before the section the talk started at */
  keeping: { state: 'ok' | 'ahead' | 'behind'; text: string } | null;
}

/**
 * Compares the timer with the plan. Where you are inside a section isn't known,
 * so any moment planned for the current section counts as on time.
 */
export function talkClock(plan: TalkPlan, start: TalkStart, run: Section[], current: number, timer: number): TalkClock {
  const from = startIndex(start, run), began = plan.starts[from] ?? 0;
  const limit = start.at + plan.total - began;
  if (!plan.planned) return { limit, state: 'ok', keeping: null };
  const state = timeState(timer, limit);
  if (current < from) return { limit, state: 'ok', keeping: null };
  const now = timer - start.at + began;
  const early = (plan.starts[current] ?? 0) - now;
  const late = now - (plan.starts[current + 1] ?? plan.total);
  const min = (s: number) => `${Math.max(1, Math.round(s / 60))} min`;
  if (late > SLACK) return { limit, state, keeping: { state: 'behind', text: `${min(late)} behind` } };
  if (early > SLACK) return { limit, state, keeping: { state: 'ahead', text: `${min(early)} ahead` } };
  return { limit, state, keeping: { state: 'ok', text: 'On time' } };
}

/** "soon" in the last fifth of the time (15 seconds to 2 minutes), "over" once it is used up. */
export function timeState(elapsed: number, limit: number): 'ok' | 'soon' | 'over' {
  if (limit <= 0) return 'ok';
  if (elapsed > limit) return 'over';
  return limit - elapsed <= Math.max(15, Math.min(120, limit / 5)) ? 'soon' : 'ok';
}

/** Which word of `text` a character is in, counting words the way wordsToSay does. */
export function wordsBefore(text: string): (offset: number) => number {
  const starts = [...text.matchAll(/\S+/g)].filter(m => /[\p{L}\p{N}]/u.test(m[0])).map(m => m.index);
  return offset => {
    let lo = 0, hi = starts.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (starts[mid] <= offset) lo = mid + 1; else hi = mid; }
    return Math.max(0, lo - 1);
  };
}

const WOBBLE = 10;

/** Speaking pace over a whole talk, from voice following's position in the script. */
export class PaceMeter {
  /** time of the last position, and the furthest word reached: the position wobbles, and a word counts once */
  private last: { t: number; top: number } | null = null;
  private words = 0;
  private ms = 0;
  /** `t` in milliseconds, `pos` in words. */
  add(t: number, pos: number) {
    const a = this.last;
    if (!a) { this.last = { t, top: pos }; return; }
    const dt = t - a.t, n = pos - a.top;
    // a long pause, going back to read again, or skipping ahead is not speaking pace
    if (dt > 5000 || n < -WOBBLE || n > 3 + dt / 150) { this.last = { t, top: pos }; return; }
    this.last = { t, top: Math.max(a.top, pos) };
    this.words += Math.max(0, n); this.ms += dt;
  }
  /** The position is about to change for another reason, such as a new section. */
  lift() { this.last = null; }
  /** Words a minute, or null before there is a minute of speech. */
  pace(): number | null {
    return this.ms < 60_000 ? null : usablePace((this.words / this.ms) * 60_000);
  }
}

/** The pace to save, to the nearest 5, or null if it is close enough to the saved one. */
export function paceToSave(saved: number, measured: number | null): number | null {
  return measured === null || Math.abs(measured - saved) < 8 ? null : Math.round(measured / 5) * 5;
}
