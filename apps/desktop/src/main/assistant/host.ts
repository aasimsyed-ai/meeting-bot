import { app, BrowserWindow, globalShortcut } from 'electron';
import type { AppEvent, AssistantStatus } from '../../shared/types';
import type { Transcriber } from '../capture/session';
import type { Env } from '../env';
import { log } from '../log';
import type { Services } from '../services';
import { Assistant } from './assistant';
import { Brain, type MessagesClient } from './brain';
import { ElectronDesktop } from './electron-desktop';
import { Overlay } from './overlay';
import { TestDesktop } from './test-desktop';
import { AssistantError, type Desktop } from './types';
import { ElectronVoice } from './voice';

export interface AssistantHost {
  assistant: Assistant;
  /** Shows a new status in the small window. */
  show(s: AssistantStatus): void;
  /** Applies settings: the shortcut and hands-free listening. */
  sync(): void;
  close(): void;
}

/** Connects the assistant to Electron: shortcut, microphone, small window and this computer. */
export function createAssistant(opts: {
  services: Services;
  env: Env;
  preloadDir: string;
  rendererDir: string;
  rendererUrl: string | null;
  helperPath: string;
  mainWindow: () => BrowserWindow | null;
  createTranscriber: () => Transcriber;
  emit: (e: AppEvent) => void;
}): AssistantHost {
  const { services, env } = opts;
  let registered: string | null = null;
  let shortcutOk = true;

  const stepAside = async () => {
    // Keys and clicks belong to the app the user is working in, not to ours.
    const win = opts.mainWindow();
    if (!win || win.isDestroyed() || !win.isFocused()) return;
    win.minimize();
    // Windows needs a moment to bring the app behind it to the front.
    await new Promise((r) => setTimeout(r, 400));
  };
  // Tests never touch the computer they run on.
  const desktop: Desktop | null =
    env.appEnv === 'test'
      ? new TestDesktop()
      : process.platform === 'win32'
        ? new ElectronDesktop({
            helperPath: opts.helperPath,
            picturesDir: () => app.getPath('pictures'),
            stepAside,
          })
        : null;

  let client: { key: string; made: MessagesClient } | null = null;
  const claude = async (): Promise<MessagesClient> => {
    const key = services.settings.claudeKey();
    if (!key) throw new AssistantError('Add your Claude key on the Assistant page first.');
    if (client?.key !== key) {
      const { default: Anthropic } = await import('@anthropic-ai/sdk');
      client = { key, made: new Anthropic({ apiKey: key, timeout: 90_000 }) };
    }
    return client.made;
  };

  const assistant = new Assistant({
    desktop,
    voice: desktop
      ? new ElectronVoice({
          preloadDir: opts.preloadDir,
          rendererDir: opts.rendererDir,
          rendererUrl: opts.rendererUrl,
          micDeviceId: () => services.settings.get().capture.micDeviceId,
          createTranscriber: opts.createTranscriber,
        })
      : null,
    brain: desktop ? new Brain(desktop, claude) : null,
    settings: () => services.settings.get().assistant,
    hasClaudeKey: () => Boolean(services.settings.claudeKey()),
    speechReady: () => services.commandSpeechReady(),
    shortcutOk: () => shortcutOk,
    notes: {
      active: () => services.session.isActive,
      start: async () => void (await services.startCapture({})),
      stop: async () => void (await services.stopCapture()),
    },
    emit: (status) => opts.emit({ type: 'assistant', status }),
    now: () => new Date(),
  });

  const overlay = new Overlay({
    preloadDir: opts.preloadDir,
    rendererDir: opts.rendererDir,
    rendererUrl: opts.rendererUrl,
    onAction: (a) => {
      if (a.type === 'stop') assistant.stop();
      else assistant.confirm(a.type === 'yes');
    },
  });

  let closed = false;
  return {
    assistant,
    show: (s) => {
      if (!closed) overlay.update(s);
    },
    sync: () => {
      if (closed || !desktop) return;
      const s = services.settings.get().assistant;
      const want = s.enabled ? s.shortcut : null;
      if (want !== registered) {
        if (registered) globalShortcut.unregister(registered);
        registered = null;
        shortcutOk = true;
        if (want) {
          shortcutOk = globalShortcut.register(want, () => void assistant.toggle());
          if (shortcutOk) registered = want;
          else log.warn('assistant_shortcut_taken', { shortcut: want });
        }
      }
      if (!s.enabled) assistant.stop();
      void assistant.syncHandsFree();
    },
    close: () => {
      closed = true;
      overlay.close();
    },
  };
}
