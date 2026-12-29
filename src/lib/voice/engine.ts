// Offline speech recognition for voice following.
//
// * Audio comes from the microphone via getUserMedia, only after the presenter
//   switches voice following on. Windows shows its microphone-in-use icon.
// * Recognition runs in a Web Worker (Vosk/Kaldi compiled to WebAssembly) from
//   files bundled with the app: /vendor/vosk/vosk-worker.js and model.tar.gz.
// * Audio is never stored, written to disk or sent anywhere. Only the
//   recognised words are passed back to the teleprompter, and they are kept
//   in memory only.

export type VoiceState = 'off' | 'loading' | 'listening' | 'error';

export interface VoiceCallbacks {
  onPartial(text: string): void;
  onFinal(text: string): void;
  onState(state: VoiceState, message?: string): void;
  /** 0–1 microphone level, for the activity indicator */
  onLevel?(level: number): void;
}

const WORKER_URL = '/vendor/vosk/vosk-worker.js';
const MODEL_URL = '/vendor/vosk/model.tar.gz';

let seq = 0;

const AUDIO: MediaTrackConstraints = { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true };

/** Opens the chosen microphone; falls back to the system default if it has been unplugged. */
export async function openMic(micId?: string): Promise<MediaStream> {
  if (micId) {
    try { return await navigator.mediaDevices.getUserMedia({ audio: { ...AUDIO, deviceId: { exact: micId } }, video: false }); }
    catch (e) { if ((e as DOMException)?.name !== 'OverconstrainedError' && (e as DOMException)?.name !== 'NotFoundError') throw e; }
  }
  return navigator.mediaDevices.getUserMedia({ audio: AUDIO, video: false });
}

export const MIC_LOST = 'Microphone disconnected.';

/** Calls `lost` if the microphone goes away. Stopping it on purpose doesn't count: browsers send no event for that. */
export function onMicLost(mic: MediaStream, lost: () => void) {
  mic.getAudioTracks().forEach(t => t.addEventListener('ended', lost, { once: true }));
}

export const releaseMic = (mic: MediaStream | null) => mic?.getTracks().forEach(t => t.stop());

/** Microphones the presenter can choose from. Names appear once microphone access has been allowed. */
export async function listMics(): Promise<{ id: string; label: string }[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  const all = await navigator.mediaDevices.enumerateDevices();
  return all.filter(d => d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications')
    .map((d, i) => ({ id: d.deviceId, label: d.label || `Microphone ${i + 1}` }));
}

export class VoiceEngine {
  private worker: Worker | null = null;
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private node: ScriptProcessorNode | null = null;
  private recognizerId: string | null = null;
  private ready = false;
  private loading: Promise<void> | null = null;
  /** goes up with every start and stop, so an earlier start that is still waiting knows it is out of date */
  private run = 0;

  constructor(private cb: VoiceCallbacks) {}

  async start(vocabulary: string[], micId?: string): Promise<void> {
    this.stop(false); // lets go of anything an earlier start still holds
    const run = this.run;
    const over = () => run !== this.run;
    this.cb.onState('loading', 'Loading the offline speech model…');
    try {
      const head = await fetch(MODEL_URL, { method: 'HEAD' }).catch(() => null);
      if (!head || !head.ok) throw new Error('The offline speech model is not included in this build of Undercue. See docs/VOICE.md.');

      if (over()) return;

      // 1. microphone (Windows / WebView2 may ask for permission the first time)
      let mic: MediaStream;
      try {
        mic = await openMic(micId);
      } catch (e) {
        const name = (e as DOMException)?.name;
        throw new Error(name === 'NotAllowedError'
          ? 'Microphone access was blocked. Allow it in Windows Settings → Privacy & security → Microphone ("Let desktop apps access your microphone"), or ask IT if it is managed.'
          : name === 'NotFoundError' ? 'No microphone was found.' : `Could not open the microphone: ${(e as Error)?.message ?? e}`);
      }
      if (over()) return releaseMic(mic);
      this.stream = mic;
      onMicLost(mic, () => {
        if (over()) return;
        this.stop(false);
        this.cb.onState('error', `${MIC_LOST} Your place is kept. Press the microphone button to carry on.`);
      });

      // 2. recogniser worker
      await this.loadWorker();
      if (over()) return; // whoever stopped it has released the microphone

      // 3. audio graph → worker
      this.ctx = new AudioContext();
      const src = this.ctx.createMediaStreamSource(mic);
      this.node = this.ctx.createScriptProcessor(4096, 1, 1);
      this.node.onaudioprocess = (ev) => {
        if (!this.worker || !this.recognizerId) return;
        const input = ev.inputBuffer.getChannelData(0);
        if (this.cb.onLevel) {
          let sum = 0;
          for (let i = 0; i < input.length; i += 8) sum += input[i] * input[i];
          this.cb.onLevel(Math.min(1, Math.sqrt(sum / (input.length / 8)) * 6));
        }
        // Web Audio gives samples in -1…1; Kaldi expects the 16-bit range.
        const data = new Float32Array(input.length);
        for (let i = 0; i < input.length; i++) data[i] = input[i] * 0x8000;
        this.worker.postMessage({ action: 'audioChunk', recognizerId: this.recognizerId, data, sampleRate: this.ctx!.sampleRate }, [data.buffer]);
      };
      src.connect(this.node);
      // ScriptProcessor only runs when connected to the destination; it outputs silence.
      this.node.connect(this.ctx.destination);
      this.setVocabulary(vocabulary);
      this.cb.onState('listening');
    } catch (e) {
      if (over()) return;
      this.stop(false);
      this.cb.onState('error', (e as Error).message);
    }
  }

  private loadWorker(): Promise<void> {
    // One worker, even if voice following is stopped and started again while the model loads.
    if (this.loading) return this.loading;
    const w = new Worker(WORKER_URL);
    return this.loading = new Promise<void>((resolve, reject) => {
      this.worker = w;
      const timeout = setTimeout(() => reject(new Error('The speech model took too long to load.')), 120000);
      w.onmessage = (ev: MessageEvent) => {
        const m = ev.data;
        if (m?.event === 'load') {
          clearTimeout(timeout);
          if (m.result) { this.ready = true; resolve(); } else reject(new Error('The speech model could not be loaded.'));
        } else if (m?.event === 'partialresult' && m.recognizerId === this.recognizerId) {
          this.cb.onPartial(m.result?.partial ?? '');
        } else if (m?.event === 'result' && m.recognizerId === this.recognizerId) {
          this.cb.onFinal(m.result?.text ?? '');
        } else if (m?.event === 'error') {
          clearTimeout(timeout);
          if (!this.ready) reject(new Error(`Speech engine error: ${m.error}`));
          else console.warn('Speech engine:', m.error);
        }
      };
      w.onerror = (ev) => { clearTimeout(timeout); reject(new Error(`Speech engine failed to start: ${ev.message || 'blocked'}`)); };
      w.postMessage({ action: 'set', key: 'logLevel', value: -1 });
      w.postMessage({ action: 'load', modelUrl: new URL(MODEL_URL, location.href).href });
    }).catch(e => { if (this.worker === w) this.dropWorker(); throw e; }); // the next start tries again
  }

  /** Restricts recognition to the words of the current section (much more accurate). */
  setVocabulary(vocabulary: string[]) {
    if (!this.worker || !this.ctx) return;
    if (this.recognizerId) this.worker.postMessage({ action: 'remove', recognizerId: this.recognizerId });
    this.recognizerId = `r${++seq}`;
    const grammar = vocabulary.length ? JSON.stringify([...vocabulary.slice(0, 3000), '[unk]']) : undefined;
    this.worker.postMessage({ action: 'create', recognizerId: this.recognizerId, sampleRate: this.ctx.sampleRate, grammar });
  }

  private dropWorker() {
    this.worker?.terminate();
    this.worker = null;
    this.loading = null;
    this.ready = false;
  }

  stop(report = true) {
    this.run++;
    try { this.node?.disconnect(); } catch { /* already disconnected */ }
    this.node = null;
    this.ctx?.close().catch(() => {});
    this.ctx = null;
    releaseMic(this.stream); // releases the microphone immediately
    this.stream = null;
    if (this.worker && this.recognizerId) this.worker.postMessage({ action: 'remove', recognizerId: this.recognizerId });
    this.recognizerId = null;
    // keep the loaded model in memory for quick restart within this session
    if (report) this.cb.onState('off');
  }

  dispose() {
    this.stop(false);
    this.worker?.postMessage({ action: 'terminate' });
    this.dropWorker();
  }
}
