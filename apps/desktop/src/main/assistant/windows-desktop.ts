import { desktopCapturer, screen, type NativeImage } from 'electron';
import { execFile } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { bestMatch, type InstalledApp } from './apps';
import { powershellPath, WindowsHelper } from './helper';
import { keyCodes } from './keys';
import {
  AssistantError,
  type Browser,
  type Desktop,
  type MouseOp,
  type Picture,
  type Point,
  type PowerKind,
  type SwitchName,
  type WindowKind,
} from './types';

interface OpenWindow {
  handle: string;
  pid: number;
  minimized: boolean;
  title: string;
  app: string;
}

/** Small enough to be quick, large enough to read ordinary text. Smaller text can be zoomed. */
const MAX_WIDTH = 1366;
const MAX_HEIGHT = 1024;
const APPS_FRESH_MS = 5 * 60_000;

export class WindowsDesktop implements Desktop {
  private readonly helper: WindowsHelper;
  private apps: { at: number; list: InstalledApp[] } | null = null;

  constructor(
    private readonly opts: {
      helperPath: string;
      picturesDir: () => string;
      stepAside: () => Promise<void>;
    },
  ) {
    this.helper = new WindowsHelper(opts.helperPath);
  }

  stepAside(): Promise<void> {
    return this.opts.stepAside();
  }

  private async installed(fresh = false): Promise<InstalledApp[]> {
    if (!fresh && this.apps && Date.now() - this.apps.at < APPS_FRESH_MS) return this.apps.list;
    const list = (await this.helper.call<InstalledApp[] | null>('apps', {}, 40_000)) ?? [];
    this.apps = { at: Date.now(), list };
    return list;
  }

  async openApp(name: string): Promise<string> {
    const app =
      bestMatch(name, await this.installed()) ?? bestMatch(name, await this.installed(true));
    if (!app) throw new AssistantError(`I could not find an app called ${name}.`, 'not_found');
    await this.helper.call('launch', { app: app.id });
    return app.name;
  }

  async openUrl(url: string, browser?: Browser): Promise<void> {
    const target = webAddress(url);
    try {
      await this.helper.call('open', { target, program: browser ? `${browser}.exe` : undefined });
    } catch (err) {
      if (!browser) throw err;
      // That browser is not installed: the default one will do.
      await this.helper.call('open', { target });
    }
  }

  async openSettings(uri: string): Promise<void> {
    if (!/^ms-settings:[a-z0-9-]*$/.test(uri))
      throw new AssistantError('That is not a settings page.');
    await this.helper.call('open', { target: uri });
  }

  async window(kind: WindowKind, name: string | null): Promise<string> {
    const list = ((await this.helper.call<OpenWindow[] | null>('windows')) ?? []).filter(
      (w) => w.pid !== process.pid && w.title !== 'Program Manager',
    );
    const found = name
      ? (bestMatch(
          name,
          list.map((w) => ({ name: w.app, w })),
        ) ??
        bestMatch(
          name,
          list.map((w) => ({ name: w.title, w })),
        ))
      : null;
    const win = name ? found?.w : list.find((w) => !w.minimized);
    if (!win)
      throw new AssistantError(
        name ? `I do not see ${name} open.` : 'There is no window open.',
        'not_found',
      );
    await this.helper.call('windowAct', { handle: win.handle, kind });
    return win.app || win.title;
  }

  async keys(combo: string, repeat = 1, holdMs = 0): Promise<void> {
    await this.helper.call(
      'keys',
      { vks: keyCodes(combo), repeat, holdMs },
      30_000 + holdMs * repeat,
    );
  }

  async typeText(text: string): Promise<void> {
    await this.helper.call('text', { text }, 20_000 + text.length * 20);
  }

  volume(v: { level?: number; delta?: number; mute?: boolean }): Promise<number> {
    return this.helper.call<number>('volume', v);
  }

  brightness(v: { level?: number; delta?: number }): Promise<number> {
    return this.helper.call<number>('brightness', v);
  }

  async setSwitch(name: SwitchName, on: boolean): Promise<void> {
    if (name === 'dark mode') await this.helper.call('dark', { on });
    else await this.helper.call('radio', { kind: name === 'wifi' ? 'WiFi' : 'Bluetooth', on });
  }

  async power(kind: PowerKind): Promise<void> {
    await this.helper.call('power', { kind });
  }

  private async capture(): Promise<NativeImage> {
    const main = screen.getPrimaryDisplay();
    const thumbnailSize = {
      width: Math.round(main.size.width * main.scaleFactor),
      height: Math.round(main.size.height * main.scaleFactor),
    };
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize });
    const source = sources.find((s) => s.display_id === String(main.id)) ?? sources[0];
    if (!source || source.thumbnail.isEmpty())
      throw new AssistantError('I could not see the screen.');
    return source.thumbnail;
  }

  async screenshot(region?: { from: Point; to: Point }): Promise<Picture> {
    let img = await this.capture();
    if (region) {
      const { width, height } = img.getSize();
      const x = Math.floor(region.from.x * width);
      const y = Math.floor(region.from.y * height);
      img = img.crop({
        x,
        y,
        width: Math.max(1, Math.min(width - x, Math.ceil((region.to.x - region.from.x) * width))),
        height: Math.max(
          1,
          Math.min(height - y, Math.ceil((region.to.y - region.from.y) * height)),
        ),
      });
    }
    const size = img.getSize();
    const fit = Math.min(MAX_WIDTH / size.width, MAX_HEIGHT / size.height);
    // Whole screens are only made smaller. Zoomed parts are made larger, to be readable.
    const scale = region ? Math.min(fit, 4) : Math.min(fit, 1);
    if (scale !== 1)
      img = img.resize({
        width: Math.max(1, Math.round(size.width * scale)),
        height: Math.max(1, Math.round(size.height * scale)),
        quality: 'best',
      });
    return { data: img.toJPEG(82).toString('base64'), ...img.getSize() };
  }

  async saveScreenshot(): Promise<string> {
    const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
    const path = join(this.opts.picturesDir(), `Screenshot ${stamp}.png`);
    writeFileSync(path, (await this.capture()).toPNG());
    return path;
  }

  async mouse(op: MouseOp): Promise<void> {
    const modifiers = 'modifiers' in op && op.modifiers ? keyCodes(op.modifiers) : [];
    const { op: kind, ...rest } = op;
    await this.helper.call('mouse', { ...rest, kind, modifiers });
  }

  cursor(): Point {
    const p = screen.getCursorScreenPoint();
    const { x, y, width, height } = screen.getPrimaryDisplay().bounds;
    return { x: (p.x - x) / width, y: (p.y - y) / height };
  }

  runScript(script: string, signal: AbortSignal): Promise<string> {
    const encoded = Buffer.from(
      `$ProgressPreference='SilentlyContinue'; [Console]::OutputEncoding=[Text.Encoding]::UTF8; ${script}`,
      'utf16le',
    ).toString('base64');
    return new Promise((resolve, reject) => {
      execFile(
        powershellPath(),
        ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
        { windowsHide: true, timeout: 120_000, maxBuffer: 4 * 1024 * 1024, signal },
        (err, stdout, stderr) => {
          if (signal.aborted) return reject(new AssistantError('Stopped.', 'stopped'));
          const text = `${stdout}${err ? `\n${stderr || err.message}` : ''}`.trim();
          resolve(text.length > 8000 ? `${text.slice(0, 8000)}\n(cut short)` : text || 'Done.');
        },
      );
    });
  }

  speak(text: string): void {
    void this.helper.call('speak', { text }).catch(() => undefined);
  }

  hush(): void {
    if (!this.helper.running) return;
    void this.helper.call('hush').catch(() => undefined);
  }

  dispose(): void {
    this.helper.stop();
  }
}

/** Only ordinary web addresses: never files, scripts or other programs' links. */
export function webAddress(url: string): string {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new AssistantError('That web address does not look right.');
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:')
    throw new AssistantError('I can only open web addresses.');
  return u.href.replace(/"/g, '%22');
}
