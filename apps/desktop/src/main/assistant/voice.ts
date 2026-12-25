import { BrowserWindow, ipcMain, session as electronSession, type IpcMainEvent } from 'electron';
import { join } from 'node:path';
import {
  CAPTURE_CHANNELS,
  type CaptureChannelName,
  type CaptureWindowCommand,
  type CaptureWindowEvent,
} from '../../shared/channels';
import type { Transcriber } from '../capture/session';
import { log } from '../log';
import type { VoiceInput } from './assistant';

const PARTITION = 'assistant-voice';
/** The speech engine uses a lot of memory, so it is let go when not used for a while. */
const RELEASE_MS = 10 * 60_000;
const LOUD = 0.012;
/** At most this much audio is kept while the engine starts (about 40 seconds). */
const MAX_WAITING = 16_000 * 40;

/** Microphone (through a hidden page) into the on-device speech engine. Audio is never saved. */
export class ElectronVoice implements VoiceInput {
  private win: BrowserWindow | null = null;
  private engine: Promise<Transcriber> | null = null;
  private live: Transcriber | null = null;
  private waiting: Float32Array[] = [];
  private waitingSamples = 0;
  private lastLoud = 0;
  private on: { text(text: string): void; failed(message: string): void } | null = null;
  private listening = false;
  private release: NodeJS.Timeout | null = null;

  constructor(
    private readonly opts: {
      preloadDir: string;
      rendererUrl: string | null;
      rendererDir: string;
      micDeviceId: () => string | null;
      createTranscriber: () => Transcriber;
    },
  ) {}

  private readonly onAudio = (e: IpcMainEvent, channel: CaptureChannelName, data: ArrayBuffer) => {
    if (!this.win || this.win.isDestroyed() || e.sender !== this.win.webContents) return;
    if (!this.on || channel !== 'mic' || !(data instanceof ArrayBuffer) || data.byteLength > 64_000)
      return;
    const samples = new Float32Array(data);
    let sum = 0;
    for (const v of samples) sum += v * v;
    if (Math.sqrt(sum / Math.max(1, samples.length)) > LOUD) this.lastLoud = Date.now();
    if (this.live) this.live.push('mic', samples);
    else if (this.waitingSamples < MAX_WAITING) {
      this.waiting.push(samples);
      this.waitingSamples += samples.length;
    }
  };

  private readonly onEvent = (e: IpcMainEvent, evt: CaptureWindowEvent) => {
    if (!this.win || this.win.isDestroyed() || e.sender !== this.win.webContents) return;
    if (evt.type === 'failed')
      this.fail(
        evt.reason === 'denied'
          ? 'Microphone access is turned off in Windows settings.'
          : 'I could not find a working microphone.',
      );
    else if (evt.type === 'ended') this.fail('The microphone was disconnected.');
  };

  private fail(message: string): void {
    const on = this.on;
    this.on = null;
    this.waiting = [];
    this.waitingSamples = 0;
    on?.failed(message);
  }

  private startEngine(): Promise<Transcriber> {
    if (this.engine) return this.engine;
    const engine = this.opts.createTranscriber();
    engine.onSegment((s) => this.on?.text(s.text));
    engine.onFailure((m) => {
      this.dropEngine();
      this.fail(m);
    });
    this.engine = engine.start().then(() => {
      this.live = engine;
      for (const s of this.waiting) engine.push('mic', s);
      this.waiting = [];
      this.waitingSamples = 0;
      return engine;
    });
    this.engine.catch(() => {
      this.engine = null;
    });
    return this.engine;
  }

  private dropEngine(): void {
    void this.live?.stop();
    this.live = null;
    this.engine = null;
  }

  private async page(): Promise<BrowserWindow> {
    if (this.win && !this.win.isDestroyed()) return this.win;
    if (!this.listening) {
      this.listening = true;
      ipcMain.on(CAPTURE_CHANNELS.audio, this.onAudio);
      ipcMain.on(CAPTURE_CHANNELS.event, this.onEvent);
    }
    const ses = electronSession.fromPartition(PARTITION);
    ses.setPermissionRequestHandler((_wc, permission, cb, details) => {
      const types = (details as { mediaTypes?: string[] }).mediaTypes ?? [];
      cb(permission === 'media' && types.includes('audio') && !types.includes('video'));
    });
    ses.setPermissionCheckHandler((_wc, permission) => permission === 'media');
    const win = new BrowserWindow({
      show: false,
      width: 320,
      height: 200,
      skipTaskbar: true,
      webPreferences: {
        partition: PARTITION,
        preload: join(this.opts.preloadDir, 'capture.cjs'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        backgroundThrottling: false,
      },
    });
    this.win = win;
    if (this.opts.rendererUrl) await win.loadURL(`${this.opts.rendererUrl}/capture.html`);
    else await win.loadFile(join(this.opts.rendererDir, 'capture.html'));
    return win;
  }

  private async command(cmd: CaptureWindowCommand): Promise<void> {
    const win = await this.page();
    await win.webContents.executeJavaScript(
      `window.__capture && window.__capture.run(${JSON.stringify(cmd)})`,
      true,
    );
  }

  async open(on: { text(text: string): void; failed(message: string): void }): Promise<void> {
    if (this.release) clearTimeout(this.release);
    this.on = on;
    this.lastLoud = Date.now();
    // The engine may still be starting: audio waits for it, so no words are lost.
    this.startEngine().catch((err: unknown) => {
      log.error('assistant_engine_failed', { error: err instanceof Error ? err : String(err) });
      this.fail('The speech engine could not start. Try downloading it again in Settings.');
    });
    await this.command({
      type: 'start',
      mic: true,
      micDeviceId: this.opts.micDeviceId(),
      system: false,
    });
  }

  quietMs(): number {
    return Date.now() - this.lastLoud;
  }

  async close(): Promise<void> {
    const mine = this.on;
    await this.command({ type: 'stop' }).catch(() => undefined);
    const engine = await this.engine?.catch(() => null);
    await engine?.flush();
    // Listening may already have started again.
    if (this.on !== mine) return;
    this.on = null;
    if (this.release) clearTimeout(this.release);
    this.release = setTimeout(() => {
      if (!this.on) this.dropEngine();
    }, RELEASE_MS);
  }

  dispose(): void {
    if (this.release) clearTimeout(this.release);
    this.on = null;
    this.dropEngine();
    ipcMain.off(CAPTURE_CHANNELS.audio, this.onAudio);
    ipcMain.off(CAPTURE_CHANNELS.event, this.onEvent);
    if (this.win && !this.win.isDestroyed()) this.win.destroy();
    this.win = null;
  }
}
