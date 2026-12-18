// Speech/silence detection from microphone loudness only (no recognition).
// Used to pause auto-scroll while the presenter is not speaking.
// Pure and unit tested; the microphone side lives in silence.ts.

export interface GateOptions {
  /** how long speech must stop before we call it a pause (ms) */
  hangoverMs: number;
  /** how long sound must last before we call it speech (ms) — ignores clicks and coughs */
  attackMs: number;
  /** speech must be this many times louder than the background noise */
  ratio: number;
  /** absolute minimum level counted as speech (RMS, 0–1) */
  minLevel: number;
}

export const DEFAULT_GATE: GateOptions = { hangoverMs: 900, attackMs: 120, ratio: 2.6, minLevel: 0.012 };

export class SpeechGate {
  /** estimated background noise level (RMS) */
  floor = 0.005;
  speaking = false;
  private loudSince = -1;
  private lastLoud = -Infinity;
  private recent: { t: number; level: number }[] = [];

  constructor(private o: GateOptions = DEFAULT_GATE) {}

  /** Feed one loudness measurement (RMS 0–1) taken at time t (ms). Returns whether the presenter is speaking. */
  feed(level: number, t: number): boolean {
    // Background noise = the quietest level in the last 2 seconds. Speech always
    // has small gaps between syllables and words; a fan or air-con does not.
    this.recent.push({ t, level });
    while (this.recent.length && this.recent[0].t < t - 2000) this.recent.shift();
    let min = Infinity;
    for (const r of this.recent) min = Math.min(min, r.level);
    this.floor = Math.max(0.0005, this.floor + (min - this.floor) * 0.3);
    const threshold = Math.max(this.o.minLevel, this.floor * this.o.ratio);
    const loud = level > threshold;

    if (loud) {
      this.lastLoud = t;
      if (this.loudSince < 0) this.loudSince = t;
      if (!this.speaking && t - this.loudSince >= this.o.attackMs) this.speaking = true;
    } else {
      this.loudSince = -1;
      if (this.speaking && t - this.lastLoud >= this.o.hangoverMs) this.speaking = false;
    }
    return this.speaking;
  }
}
