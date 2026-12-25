import { BrowserWindow, ipcMain, screen, type IpcMainEvent } from 'electron';
import { join } from 'node:path';
import { OVERLAY_CHANNELS, type OverlayAction } from '../../shared/channels';
import type { AssistantStatus } from '../../shared/types';

const WIDTH = 460;
const LINGER_MS = 6000;

/**
 * The small window that shows what the assistant hears and does. It never takes the keyboard,
 * so typed words go to the app the user was in, and it is left out of screenshots.
 */
export class Overlay {
  private win: BrowserWindow | null = null;
  private ready = false;
  private last: AssistantStatus | null = null;
  private hideTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly opts: {
      preloadDir: string;
      rendererDir: string;
      rendererUrl: string | null;
      onAction: (a: OverlayAction) => void;
    },
  ) {
    ipcMain.on(OVERLAY_CHANNELS.action, this.onAction);
  }

  private readonly onAction = (e: IpcMainEvent, a: OverlayAction) => {
    if (!this.win || this.win.isDestroyed() || e.sender !== this.win.webContents) return;
    if (a?.type === 'ready') {
      this.ready = true;
      this.send();
    } else if (a?.type === 'height') this.place(Number(a.height));
    else if (a?.type === 'yes' || a?.type === 'no' || a?.type === 'stop') this.opts.onAction(a);
  };

  update(s: AssistantStatus): void {
    const wasBusy = this.last !== null && this.last.state !== 'idle';
    this.last = s;
    if (s.state === 'idle') {
      if (!wasBusy) return;
      if (this.hideTimer) clearTimeout(this.hideTimer);
      this.hideTimer = setTimeout(() => this.win?.hide(), s.message ? LINGER_MS : 0);
    } else {
      if (this.hideTimer) clearTimeout(this.hideTimer);
      this.hideTimer = null;
      this.open();
    }
    this.send();
  }

  private send(): void {
    if (!this.win || this.win.isDestroyed() || !this.ready || !this.last) return;
    const state = this.last.state;
    // While it works, its own clicks must reach whatever is behind this window.
    this.win.setIgnoreMouseEvents(state !== 'listening' && state !== 'confirm');
    this.win.webContents.send(OVERLAY_CHANNELS.status, this.last);
    if (state !== 'idle' && !this.win.isVisible()) this.win.showInactive();
  }

  private open(): void {
    if (this.win && !this.win.isDestroyed()) return;
    this.ready = false;
    const win = new BrowserWindow({
      show: false,
      width: WIDTH,
      height: 120,
      frame: false,
      transparent: true,
      resizable: false,
      focusable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      hasShadow: false,
      title: 'Assistant',
      webPreferences: {
        preload: join(this.opts.preloadDir, 'overlay.cjs'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      },
    });
    this.win = win;
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setContentProtection(true);
    this.place(120);
    if (this.opts.rendererUrl) void win.loadURL(`${this.opts.rendererUrl}/overlay.html`);
    else void win.loadFile(join(this.opts.rendererDir, 'overlay.html'));
  }

  private place(height: number): void {
    if (!this.win || this.win.isDestroyed() || !Number.isFinite(height)) return;
    const area = screen.getPrimaryDisplay().workArea;
    const h = Math.round(Math.max(60, Math.min(height, area.height * 0.6)));
    this.win.setBounds({
      x: Math.round(area.x + (area.width - WIDTH) / 2),
      y: Math.round(area.y + area.height - h - 12),
      width: WIDTH,
      height: h,
    });
  }

  close(): void {
    if (this.hideTimer) clearTimeout(this.hideTimer);
    ipcMain.off(OVERLAY_CHANNELS.action, this.onAction);
    if (this.win && !this.win.isDestroyed()) this.win.destroy();
    this.win = null;
  }
}
