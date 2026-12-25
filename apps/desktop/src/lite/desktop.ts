import { AssistantError, type Picture, type Point } from '../main/assistant/types';
import { MAX_HEIGHT, MAX_WIDTH, WindowsDesktop } from '../main/assistant/windows-desktop';

export const WINDOW_TITLE = 'Voice Assistant';

/** The Windows computer, with everything done by the PowerShell helper. */
export class ScriptDesktop extends WindowsDesktop {
  constructor(helperPath: string) {
    super({ helperPath, ownTitle: WINDOW_TITLE, stepAside: () => this.minimizeOwn() });
  }

  private async own(): Promise<{ handle: string; front: boolean } | null> {
    const list =
      (await this.helper.call<{ handle: string; title: string; minimized: boolean }[] | null>(
        'windows',
      )) ?? [];
    const win = list.find((w) => w.title === WINDOW_TITLE);
    return win ? { handle: win.handle, front: list.find((w) => !w.minimized) === win } : null;
  }

  /** Keys and clicks belong to the app the user is working in, not to our own window. */
  private async minimizeOwn(): Promise<void> {
    const win = await this.own();
    if (!win?.front) return;
    await this.helper.call('windowAct', { handle: win.handle, kind: 'minimize' });
    await new Promise((r) => setTimeout(r, 400));
  }

  /** Brings our window forward, so a question can be read and answered. */
  async showOwn(): Promise<void> {
    const win = await this.own();
    if (win && !win.front)
      await this.helper.call('windowAct', { handle: win.handle, kind: 'focus' });
  }

  async screenshot(region?: { from: Point; to: Point }): Promise<Picture> {
    try {
      return await this.helper.call<Picture>('screenshot', {
        ...region,
        maxWidth: MAX_WIDTH,
        maxHeight: MAX_HEIGHT,
      });
    } catch {
      throw new AssistantError('I could not see the screen.');
    }
  }

  saveScreenshot(): Promise<string> {
    return this.helper.call<string>('screenshot', { save: true });
  }

  cursor(): Promise<Point> {
    return this.helper.call<Point>('cursor');
  }

  /** Locks a secret to this Windows user, with Windows' own protection. */
  protect(text: string): Promise<string> {
    return this.helper.call<string>('protect', { text });
  }

  unprotect(text: string): Promise<string> {
    return this.helper.call<string>('unprotect', { text });
  }
}
