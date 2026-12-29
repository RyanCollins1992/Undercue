// The microphone going away, and stopping while it is still opening.
// A stand-in microphone, sound system and speech worker: no real device is used.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VoiceEngine } from '../src/lib/voice/engine';
import { SilenceMonitor } from '../src/lib/voice/silence';

/** Like the browser's: stopping it on purpose sends no "ended" event, losing the device does. */
class Track extends EventTarget {
  readyState = 'live';
  stop() { this.readyState = 'ended'; }
  unplug() { this.readyState = 'ended'; this.dispatchEvent(new Event('ended')); }
}
class Mic { track = new Track(); getTracks() { return [this.track]; } getAudioTracks() { return [this.track]; } }

let mics: Mic[], contexts: { closed: boolean }[], workers: FakeWorker[];
let opening: null | (() => void)[]; // when set, microphones wait here before they open
let modelLoads: boolean;
let level: number;

class FakeWorker {
  onmessage: ((e: unknown) => void) | null = null;
  terminated = false;
  constructor() { workers.push(this); }
  loaded() { this.onmessage?.({ data: { event: 'load', result: true } }); }
  postMessage(m: { action: string }) { if (m.action === 'load' && modelLoads) queueMicrotask(() => this.loaded()); }
  terminate() { this.terminated = true; }
}
const node = () => ({ connect() {}, disconnect() {}, fftSize: 0, getFloatTimeDomainData: (b: Float32Array) => b.fill(level && Date.now() % 400 < 300 ? level : 0) }); // speech has gaps
class FakeContext {
  closed = false; sampleRate = 48000; destination = {};
  constructor() { contexts.push(this); }
  createMediaStreamSource = node; createScriptProcessor = node; createAnalyser = node;
  close() { this.closed = true; return Promise.resolve(); }
}
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
const live = () => mics.filter(m => m.track.readyState === 'live').length;

beforeEach(() => {
  mics = []; contexts = []; workers = []; opening = null; modelLoads = true; level = 0;
  vi.useFakeTimers({ now: 300 }); // a fixed clock: the made-up speech depends on it
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('location', { href: 'http://tauri.localhost/prompter.html' });
  vi.stubGlobal('fetch', async () => ({ ok: true }));
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('AudioContext', FakeContext);
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => {
    if (opening) await new Promise<void>(r => opening!.push(r));
    const m = new Mic(); mics.push(m); return m;
  } } });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('voice following', () => {
  const engine = () => {
    const states: string[] = [];
    const e = new VoiceEngine({ onPartial() {}, onFinal() {}, onState: (s, m) => states.push(s === 'error' ? `error: ${m}` : s) });
    return { e, states };
  };

  it('says so and lets go of the sound when the microphone is unplugged', async () => {
    const { e, states } = engine();
    await e.start(['hello']);
    expect(states).toEqual(['loading', 'listening']);
    mics[0].track.unplug();
    expect(states).toHaveLength(3);
    expect(states[2]).toMatch(/^error: Microphone disconnected/);
    expect(contexts[0].closed).toBe(true);
    expect(mics).toHaveLength(1); // it does not open another one by itself
  });

  it('notices when it is unplugged while the speech model is loading', async () => {
    modelLoads = false;
    const { e, states } = engine();
    const started = e.start([]); await flush();
    mics[0].track.unplug();
    expect(states.at(-1)).toMatch(/Microphone disconnected/);
    workers[0].loaded(); await started;
    expect(states.at(-1)).toMatch(/Microphone disconnected/);
    expect(contexts).toHaveLength(0);
  });

  it('shows no message when it is stopped on purpose', async () => {
    const { e, states } = engine();
    await e.start([]);
    e.stop();
    mics[0].track.unplug();
    expect(states).toEqual(['loading', 'listening', 'off']);
  });

  it('starts again after a loss, and the old microphone no longer matters', async () => {
    const { e, states } = engine();
    await e.start([]);
    mics[0].track.unplug();
    await e.start([]);
    mics[0].track.unplug();
    expect(states.at(-1)).toBe('listening');
    expect(live()).toBe(1);
    mics[1].track.unplug();
    expect(states.at(-1)).toMatch(/Microphone disconnected/);
  });

  it('leaves one microphone on after stopping and starting quickly', async () => {
    opening = [];
    const { e, states } = engine();
    const first = e.start([]); await flush();
    e.stop();
    const second = e.start([]); await flush();
    opening.splice(0).forEach(open => open());
    await Promise.all([first, second]);
    expect(live()).toBe(1);
    expect(contexts.filter(c => !c.closed)).toHaveLength(1);
    expect(states.filter(s => s === 'listening')).toHaveLength(1);
    e.stop();
    expect(live()).toBe(0);
  });

  it('loads the speech model once when it is restarted while loading', async () => {
    modelLoads = false;
    const { e, states } = engine();
    const first = e.start([]); await flush();
    e.stop();
    const second = e.start([]); await flush();
    expect(workers).toHaveLength(1);
    workers[0].loaded(); await Promise.all([first, second]);
    expect(states.at(-1)).toBe('listening');
    expect(live()).toBe(1);
  });

  it('does not open the microphone when it is stopped before that', async () => {
    let answer = (_: unknown) => {};
    vi.stubGlobal('fetch', () => new Promise(r => { answer = r; }));
    const { e, states } = engine();
    const started = e.start([]);
    e.stop();
    answer({ ok: true }); await started;
    expect(mics).toHaveLength(0);
    expect(states).toEqual(['loading', 'off']);
  });

  it('lets go of the first microphone if it is started twice', async () => {
    const { e } = engine();
    await e.start([]);
    await e.start([]);
    expect(live()).toBe(1);
    e.stop();
    expect(live()).toBe(0);
  });

  it('can try the speech model again after it failed to load', async () => {
    modelLoads = false;
    const { e, states } = engine();
    const first = e.start([]); await flush();
    workers[0].onmessage?.({ data: { event: 'load', result: false } }); await first;
    expect(states.at(-1)).toMatch(/could not be loaded/);
    expect(live()).toBe(0);
    modelLoads = true;
    await e.start([]);
    expect(states.at(-1)).toBe('listening');
    expect(workers.filter(w => !w.terminated)).toHaveLength(1);
  });
});

describe('pause when I stop talking', () => {
  const monitor = () => {
    const errors: [string, boolean][] = [], changes: boolean[] = [];
    const m = new SilenceMonitor(s => changes.push(s), (msg, lost) => errors.push([msg, lost]));
    return { m, errors, changes };
  };

  it('says the microphone was lost, and stops measuring', async () => {
    const { m, errors, changes } = monitor();
    await m.start();
    level = 0.2; vi.advanceTimersByTime(500);
    expect(changes).toEqual([true]);
    mics[0].track.unplug();
    level = 0; vi.advanceTimersByTime(5000);
    expect(errors).toEqual([[expect.stringMatching(/^Microphone disconnected/), true]]);
    expect(changes).toEqual([true]);
    expect(contexts[0].closed).toBe(true);
    expect(mics).toHaveLength(1);
  });

  it('shows no message when it is stopped on purpose', async () => {
    const { m, errors } = monitor();
    await m.start();
    m.stop();
    mics[0].track.unplug();
    expect(errors).toEqual([]);
    expect(live()).toBe(0);
  });

  it('does not leave the microphone on when it is stopped while opening', async () => {
    opening = [];
    const { m, changes } = monitor();
    const started = m.start(); await flush();
    m.stop();
    opening.splice(0).forEach(open => open()); await started;
    expect(mics).toHaveLength(1);
    expect(live()).toBe(0);
    level = 0.2; vi.advanceTimersByTime(1000);
    expect(changes).toEqual([]);
  });

  it('tells whether it is measuring', async () => {
    expect(await monitor().m.start()).toBe(true);
    const { m } = monitor();
    const started = m.start(); m.stop();
    expect(await started).toBe(false);
  });

  it('a microphone that could not be opened is not a lost one', async () => {
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => { throw Object.assign(new Error('no'), { name: 'NotFoundError' }); } } });
    const { m, errors } = monitor();
    expect(await m.start()).toBe(false);
    expect(errors).toEqual([['Could not open the microphone.', false]]);
  });
});
