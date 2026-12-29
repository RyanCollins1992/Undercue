// Microphone loudness monitor for "pause auto-scroll when I stop talking".
// Measures volume only — no speech recognition, nothing recorded or stored.
import { SpeechGate } from './gate';
import { MIC_LOST, onMicLost, openMic, releaseMic } from './engine';

export class SilenceMonitor {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private timer: number | undefined;
  private gate = new SpeechGate();
  private stopped = false;

  /** `lost`: the microphone was working and went away, rather than failing to open */
  constructor(private onChange: (speaking: boolean) => void, private onError: (msg: string, lost: boolean) => void, private micId?: string) {}

  /** Returns whether it is now measuring. */
  async start(): Promise<boolean> {
    let mic: MediaStream;
    try {
      mic = await openMic(this.micId);
    } catch (e) {
      if (this.stopped) return false;
      const name = (e as DOMException)?.name;
      this.onError(name === 'NotAllowedError'
        ? 'Microphone access is blocked, so auto-scroll cannot pause when you stop talking.'
        : 'Could not open the microphone.', false);
      return false;
    }
    if (this.stopped) { releaseMic(mic); return false; } // auto-scroll was switched off while it was opening
    this.stream = mic;
    onMicLost(mic, () => {
      if (this.stopped) return;
      this.stop();
      this.onError(MIC_LOST, true);
    });
    this.ctx = new AudioContext();
    const analyser = this.ctx.createAnalyser();
    analyser.fftSize = 1024;
    this.ctx.createMediaStreamSource(mic).connect(analyser);
    const buf = new Float32Array(analyser.fftSize);
    let last = false;
    this.timer = window.setInterval(() => {
      analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      const speaking = this.gate.feed(Math.sqrt(sum / buf.length), performance.now());
      if (speaking !== last) { last = speaking; this.onChange(speaking); }
    }, 50);
    return true;
  }

  stop() {
    this.stopped = true;
    window.clearInterval(this.timer);
    this.ctx?.close().catch(() => {});
    this.ctx = null;
    releaseMic(this.stream);
    this.stream = null;
  }
}
