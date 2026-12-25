import { Worker } from 'node:worker_threads';
import type { VoiceInput } from '../main/assistant/assistant';
import type { ModelPaths } from '../main/transcription/models';
import type { FromWorker, ToWorker } from './speech-worker';

const LOUD = 0.012;

/** Microphone sound from our page, turned into text by the speech engine in its own thread. */
export class PageVoice implements VoiceInput {
  private worker: Worker | null = null;
  private on: Parameters<VoiceInput['open']>[0] | null = null;
  private lastLoud = 0;
  private flushes = new Map<number, () => void>();
  private nextFlush = 1;
  private micStopped: (() => void) | null = null;

  constructor(
    private readonly opts: {
      workerUrl: URL;
      paths: () => ModelPaths;
      /** Asks the page to turn the microphone on or off. False when no page is open. */
      mic: (on: boolean) => boolean;
    },
  ) {}

  /** Loads the speech engine ahead of time: it takes several seconds. */
  warm(): void {
    if (this.worker) return;
    const worker = new Worker(this.opts.workerUrl, { workerData: this.opts.paths() });
    this.worker = worker;
    worker.on('message', (m: FromWorker) => {
      if (m.type === 'text') this.on?.text(m.text);
      else if (m.type === 'flushed') this.flushes.get(m.id)?.();
    });
    const failed = () => {
      if (this.worker !== worker) return;
      this.worker = null;
      for (const done of this.flushes.values()) done();
      this.fail('The speech engine stopped. Please try again.');
    };
    worker.on('error', failed);
    worker.on('exit', failed);
  }

  private post(m: ToWorker): void {
    this.worker?.postMessage(m);
  }

  audio(samples: Float32Array): void {
    if (!this.on) return;
    let sum = 0;
    for (const v of samples) sum += v * v;
    if (Math.sqrt(sum / Math.max(1, samples.length)) > LOUD) this.lastLoud = Date.now();
    this.post({ type: 'audio', samples });
  }

  fail(message: string): void {
    const on = this.on;
    this.on = null;
    on?.failed(message);
  }

  /** The page has sent the last of the sound. */
  stopped(): void {
    this.micStopped?.();
  }

  open(on: Parameters<VoiceInput['open']>[0]): Promise<void> {
    this.on = on;
    this.lastLoud = Date.now();
    this.warm();
    if (!this.opts.mic(true)) this.fail('Please open the Voice Assistant window first.');
    return Promise.resolve();
  }

  quietMs(): number {
    return Date.now() - this.lastLoud;
  }

  async close(): Promise<void> {
    const mine = this.on;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 1500);
      this.micStopped = () => (clearTimeout(timer), resolve());
      if (!this.opts.mic(false)) this.micStopped();
    });
    this.micStopped = null;
    if (this.worker) {
      const id = this.nextFlush++;
      await new Promise<void>((resolve) => {
        this.flushes.set(id, resolve);
        this.post({ type: 'flush', id });
      });
      this.flushes.delete(id);
    }
    if (this.on === mine) this.on = null;
  }

  dispose(): void {
    this.on = null;
    const worker = this.worker;
    this.worker = null;
    void worker?.terminate();
  }
}
