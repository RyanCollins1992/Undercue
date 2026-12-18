// Voice-following benchmark: simulated presenters (skips, ad-libs, misheard
// words, interruptions, repeated phrases) fed through the Follower, word
// chunks at a time, the way the recogniser delivers them.
//
// Measures how far the reading position ever runs AHEAD of what was actually
// said (the dangerous error: the script scrolls away), how far it lags at the
// end, and whether it ever jumps backwards. Run with `npm test`; the summary
// table prints to the console. Any future recogniser (e.g. sherpa-onnx) should
// be compared on the same scenarios before it replaces Vosk.
import { afterAll, describe, expect, it } from 'vitest';
import { Follower, tokenize } from '../src/lib/voice/align';

const SCRIPT = [
  'Good morning everyone, and thank you for joining this demonstration of the new claims assistant.',
  'Over the next fifteen minutes I will show you how a handler opens a claim, checks the policy and approves a payment.',
  'First, we open the claim from the inbox. The assistant has already read the attachments and summarised the incident.',
  'Notice that the coverage check runs automatically. If the policy has lapsed, the handler sees a warning straight away.',
  'Next, the handler reviews the reserve. The assistant suggests an amount based on similar claims from the last two years.',
  'Finally, we approve the payment. The audit trail records who approved it, when, and which rules were applied.',
  'That is the whole journey, from first notice of loss to payment, in under five minutes.',
].join(' ');

const toks = tokenize(SCRIPT);
const W = toks.map(t => t.w);
/** index of the first token of sentence n (0-based) */
const sentenceStart = (n: number) => {
  let count = 0;
  for (let i = 0; i < toks.length; i++) {
    if (count === n) return i;
    if (/[.!?]/.test(SCRIPT.slice(toks[i].end, (toks[i + 1]?.start ?? SCRIPT.length)))) count++;
  }
  return toks.length;
};

// deterministic pseudo-random
function rng(seed: number) { return () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff); }
const NOISE = ['um', 'the', 'and', 'cheese', 'banana', 'river', 'quality', 'okay', 'sort', 'of'];

interface Step { word: string; truth: number }   // truth: script index the presenter has reached (-1 = off script)

function run(steps: Step[], chunk = 3) {
  const f = new Follower(SCRIPT);
  let maxAhead = 0, backJumps = 0, last = -1, truth = -1;
  const trace: number[] = [];
  let offScriptSeen = false;
  for (let i = 0; i < steps.length; i += chunk) {
    const part = steps.slice(i, i + chunk);
    for (const s of part) if (s.truth >= 0) truth = Math.max(truth, s.truth);
    const u = f.finalResult(part.map(s => s.word).join(' '));
    if (f.offScript()) offScriptSeen = true;
    if (u.position < last - 1) backJumps++;
    last = u.position;
    maxAhead = Math.max(maxAhead, f.position - truth);
    trace.push(f.position);
  }
  return { final: f.position, truth, maxAhead, backJumps, offScriptSeen, trace, follower: f };
}

const read = (from: number, to: number): Step[] => W.slice(from, to).map((w, k) => ({ word: w, truth: from + k }));
const say = (text: string): Step[] => text.split(' ').map(w => ({ word: w, truth: -1 }));

const results: Record<string, { final: number; target: number; endLag: number; maxAhead: number; backJumps: number }> = {};
const record = (name: string, r: ReturnType<typeof run>, target: number) => {
  results[name] = { final: r.final, target, endLag: target - r.final, maxAhead: r.maxAhead, backJumps: r.backJumps };
};
afterAll(() => { console.table(results); });

describe('voice-following benchmark', () => {
  it('clean read: follows to the end, never ahead, never backwards', () => {
    const r = run(read(0, W.length));
    record('clean read', r, W.length - 1);
    expect(r.final).toBeGreaterThanOrEqual(W.length - 3);
    expect(r.maxAhead).toBeLessThanOrEqual(1);
    expect(r.backJumps).toBe(0);
  });

  it('misheard words (15% substituted, 8% dropped)', () => {
    const rand = rng(7);
    const steps: Step[] = [];
    W.forEach((w, i) => {
      const x = rand();
      if (x < 0.08) return;                                     // dropped
      steps.push({ word: x < 0.23 ? NOISE[Math.floor(rand() * NOISE.length)] : w, truth: i });
    });
    const r = run(steps);
    record('misheard 15% / dropped 8%', r, W.length - 1);
    expect(r.final).toBeGreaterThanOrEqual(W.length - 6);
    expect(r.maxAhead).toBeLessThanOrEqual(2);
    expect(r.backJumps).toBe(0);
  });

  it('skipped sentence: picks up in the next one', () => {
    const s2 = sentenceStart(2), s3 = sentenceStart(3), s4 = sentenceStart(4);
    const r = run([...read(0, s2), ...read(s3, s4)]);
    record('skipped a sentence', r, s4 - 1);
    expect(r.final).toBeGreaterThanOrEqual(s4 - 3);
    expect(r.backJumps).toBe(0);
  });

  it('ad-lib: holds position, reports off script, then resumes', () => {
    const s3 = sentenceStart(3), s5 = sentenceStart(5);
    const before = run(read(0, s3)).final;
    const steps = [...read(0, s3),
      ...say('so before I go on let me just mention that my colleague will send round the slides after the call and you can ping me with questions anytime'),
      ...read(s3, s5)];
    const f = new Follower(SCRIPT);
    let duringMax = -1, sawOff = false;
    const adlibEnd = s3 + 28;
    for (let i = 0; i < steps.length; i += 3) {
      f.finalResult(steps.slice(i, i + 3).map(s => s.word).join(' '));
      if (i >= s3 && i < adlibEnd) { duringMax = Math.max(duringMax, f.position); sawOff ||= f.offScript(); }
    }
    results['ad-lib then resume'] = { final: f.position, target: s5 - 1, endLag: s5 - 1 - f.position, maxAhead: duringMax - before, backJumps: 0 };
    expect(duringMax - before).toBeLessThanOrEqual(2);         // did not wander off during the aside
    expect(sawOff).toBe(true);
    expect(f.offScript()).toBe(false);                         // back on script at the end
    expect(f.position).toBeGreaterThanOrEqual(s5 - 3);
  });

  it('interruption with script-like words does not cause a jump', () => {
    const s2 = sentenceStart(2);
    const r = run([...read(0, s2),
      ...say('sorry can you hear me the payment the claim the policy yes the policy one moment'),
      ...read(s2, sentenceStart(3))]);
    record('interruption (script words)', r, sentenceStart(3) - 1);
    expect(r.maxAhead).toBeLessThanOrEqual(3);
    expect(r.final).toBeGreaterThanOrEqual(sentenceStart(3) - 3);
  });

  it('repeated phrase: reading the first one does not jump to the second', () => {
    // "the handler" and "the assistant" each appear several times
    const s3 = sentenceStart(3), s4 = sentenceStart(4);
    const r = run(read(0, s4));
    record('repeated phrases', r, s4 - 1);
    expect(r.maxAhead).toBeLessThanOrEqual(1);
    expect(r.final).toBeLessThan(sentenceStart(5));
    expect(r.final).toBeGreaterThanOrEqual(s3);
  });

  it('re-reading a sentence never pushes the position forward', () => {
    const s2 = sentenceStart(2), s3 = sentenceStart(3);
    const r = run([...read(0, s3), ...read(s2, s3), ...read(s3, sentenceStart(4))]);
    record('re-read a sentence', r, sentenceStart(4) - 1);
    expect(r.maxAhead).toBeLessThanOrEqual(1);
    expect(r.final).toBeGreaterThanOrEqual(sentenceStart(4) - 3);
  });

  it('jumping ahead by several sentences is followed once there is clear evidence', () => {
    const r = run([...read(0, sentenceStart(1)), ...read(sentenceStart(5), sentenceStart(6))]);
    record('jumped ahead 4 sentences', r, sentenceStart(6) - 1);
    expect(r.final).toBeGreaterThanOrEqual(sentenceStart(6) - 4);
  });
});
