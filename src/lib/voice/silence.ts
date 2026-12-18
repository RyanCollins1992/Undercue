// Microphone loudness monitor for "pause auto-scroll when I stop talking".
// Measures volume only — no speech recognition, nothing recorded or stored.
import { SpeechGate } from './gate';
import { openMic } from './engine';

export class SilenceMonitor {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private timer: number | undefined;
  private gate = new SpeechGate();

  constructor(private onChange: (speaking: boolean) => void, private onError: (msg: string) => void, private micId?: string) {}

  async start() {
    try {
      this.stream = await openMic(this.micId);
    } catch (e) {
      const name = (e as DOMException)?.name;
      this.onError(name === 'NotAllowedError'
        ? 'Microphone access is blocked, so auto-scroll cannot pause when you stop talking.'
        : 'Could not open the microphone.');
      return;
    }
    this.ctx = new AudioContext();
    const analyser = this.ctx.createAnalyser();
    analyser.fftSize = 1024;
    this.ctx.createMediaStreamSource(this.stream).connect(analyser);
    const buf = new Float32Array(analyser.fftSize);
    let last = false;
    this.timer = window.setInterval(() => {
      analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      const speaking = this.gate.feed(Math.sqrt(sum / buf.length), performance.now());
      if (speaking !== last) { last = speaking; this.onChange(speaking); }
    }, 50);
  }

  stop() {
    window.clearInterval(this.timer);
    this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.stream?.getTracks().forEach(t => t.stop());
    this.stream = null;
  }
}
