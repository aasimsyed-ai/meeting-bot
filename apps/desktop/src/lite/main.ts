import Anthropic from '@anthropic-ai/sdk';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { Assistant } from '../main/assistant/assistant';
import { Brain, type MessagesClient } from '../main/assistant/brain';
import { COMMAND_FILES, commandModel, commandPaths } from '../main/assistant/speech';
import { TestDesktop } from '../main/assistant/test-desktop';
import { AssistantError } from '../main/assistant/types';
import { log } from '../main/log';
import { downloadFiles } from '../main/transcription/models';
import { ScriptDesktop } from './desktop';
import { LocalServer } from './server';
import { Shortcut } from './shortcut';
import { settingsPatch, Store } from './store';
import { PageVoice } from './voice';

/**
 * The voice assistant without Electron: this script runs in the signed Node.js, its window is a
 * page in Edge, and Windows PowerShell does things on the computer. No program files of our own,
 * so it works with Windows Smart App Control turned on.
 */
const here = fileURLToPath(new URL('.', import.meta.url));
const data =
  process.env.VOICE_ASSISTANT_DATA ?? join(process.env.LOCALAPPDATA ?? here, 'Voice Assistant');
/** Test only: remembers what it was asked to do instead of touching the computer. */
const pretend = process.env.VOICE_ASSISTANT_PRETEND === '1';
const models = join(data, 'models');
const MODEL = 'moonshine-base-en';

log.setDirectory(join(data, 'logs'));
const store = new Store(join(data, 'settings.json'));
const real = pretend ? null : new ScriptDesktop(join(here, 'assistant.ps1'));
const desktop = real ?? new TestDesktop();
const speechReady = () => commandModel(models, MODEL) !== null;

let client: { locked: string; made: MessagesClient } | null = null;
const claude = async (): Promise<MessagesClient> => {
  const locked = store.lockedKey;
  if (!locked || !real) throw new AssistantError('Add your Claude key first.');
  if (client?.locked !== locked)
    client = {
      locked,
      made: new Anthropic({ apiKey: await real.unprotect(locked), timeout: 90_000 }),
    };
  return client.made;
};

const voice = new PageVoice({
  workerUrl: new URL('./speech-worker.mjs', import.meta.url),
  paths: () => commandPaths(models, MODEL),
  mic: (on) => server.emit({ type: 'mic', on }),
});

const noNotes = () =>
  Promise.reject(new AssistantError('Meeting notes are only in the full Meeting Assistant app.'));
let download: { progress: number; error: string | null } | null = null;
let asking = false;

const view = () => ({
  type: 'status',
  status: assistant.status(),
  settings: store.settings,
  hasKey: store.lockedKey !== null,
  download,
});
const update = () => void server.emit(view());

const assistant: Assistant = new Assistant({
  desktop,
  voice,
  brain: new Brain(desktop, claude),
  settings: () => store.settings,
  hasClaudeKey: () => store.lockedKey !== null,
  speechReady,
  shortcutOk: () => shortcut.ok,
  notes: { active: () => false, start: noNotes, stop: noNotes },
  emit: (s) => {
    update();
    const ask = s.state === 'confirm';
    if (ask !== asking && real)
      void (ask ? real.showOwn() : real.stepAside()).catch(() => undefined);
    asking = ask;
  },
  now: () => new Date(),
});

async function getSpeech(): Promise<void> {
  if (speechReady() || (download && !download.error)) return;
  const job = { progress: 0, error: null as string | null };
  download = job;
  update();
  try {
    await downloadFiles({
      root: models,
      files: COMMAND_FILES,
      fetcher: (url, signal) => fetch(url, { signal }),
      signal: new AbortController().signal,
      onProgress: (done, total) => {
        if (done / total - job.progress < 0.01 && done !== total) return;
        job.progress = done / total;
        update();
      },
    });
    download = null;
    voice.warm();
  } catch (err) {
    log.warn('speech_download_failed', { error: err instanceof Error ? err : String(err) });
    job.error =
      err instanceof Error && /^(?:The |Could )/.test(err.message)
        ? err.message
        : 'The download did not finish. Check your internet connection and try again.';
  }
  update();
}

const json = <T>(schema: z.ZodType<T>, body: Buffer): T =>
  schema.parse(JSON.parse(body.toString('utf8')));

const calls: Record<string, (body: Buffer) => unknown> = {
  audio: (body) => {
    const samples = new Float32Array(Math.floor(body.length / 2));
    for (let i = 0; i < samples.length; i++) samples[i] = body.readInt16LE(i * 2) / 32768;
    voice.audio(samples);
  },
  'mic-stopped': () => voice.stopped(),
  'mic-failed': (body) =>
    voice.fail(
      json(z.boolean(), body)
        ? 'The microphone is not allowed. Click the icon at the top of this window to allow it.'
        : 'I could not find a working microphone.',
    ),
  toggle: () => void assistant.toggle(),
  stop: () => assistant.stop(),
  confirm: (body) => assistant.confirm(json(z.boolean(), body)),
  run: (body) => void assistant.run(json(z.string().trim().min(1).max(1000), body)),
  speech: () => void getSpeech(),
  settings: (body) => {
    const patch = json(settingsPatch, body);
    store.save(patch);
    if (patch.shortcut) shortcut.set(patch.shortcut);
    update();
    void assistant.syncHandsFree();
  },
  key: async (body) => {
    const key = json(z.string().trim().max(500), body);
    if (key && !/^sk-ant-\S+$/.test(key)) return false;
    store.save({ key: key && real ? await real.protect(key) : undefined });
    update();
    return true;
  },
};

let leaving: NodeJS.Timeout | null = null;
const file = (name: string, type: string) => ({ body: readFileSync(join(here, name)), type });
const server = new LocalServer({
  pages: {
    '/': file('index.html', 'text/html; charset=utf-8'),
    '/page.js': file('page.js', 'text/javascript'),
    '/mic.js': file('mic.js', 'text/javascript'),
    '/page.css': file('page.css', 'text/css'),
  },
  call: async (name, body) => {
    const call = Object.hasOwn(calls, name) ? calls[name] : undefined;
    if (!call) throw new Error('unknown call');
    return call(body);
  },
  connected: () => {
    if (leaving) clearTimeout(leaving);
    leaving = null;
    update();
    if (speechReady()) voice.warm();
    void assistant.syncHandsFree();
  },
  // Closing the window ends everything. The wait allows for the page being reloaded.
  left: () => {
    leaving = setTimeout(() => void quit(), 5000);
  },
});

const shortcut = new Shortcut(join(here, 'shortcut.ps1'), () => void assistant.toggle(), update);

async function quit(): Promise<void> {
  shortcut.stop();
  await assistant.dispose();
  server.stop();
  process.exit(0);
}

const url = await server.start();
if (!pretend) console.log('Voice Assistant is running. Closing this window turns it off.');
if (!pretend) shortcut.set(store.settings.shortcut);
if (process.env.VOICE_ASSISTANT_NO_WINDOW === '1') console.log(url);
else {
  const edge = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles]
    .map((d) => join(d ?? '', 'Microsoft', 'Edge', 'Application', 'msedge.exe'))
    .find((p) => existsSync(p));
  if (!edge) {
    console.error('Microsoft Edge was not found.');
    process.exit(1);
  }
  // Its own profile, so the microphone permission is for this window only.
  spawn(
    edge,
    [
      `--app=${url}`,
      `--user-data-dir=${join(data, 'window')}`,
      '--window-size=460,760',
      '--no-first-run',
      '--no-default-browser-check',
      // Keep listening while the window is behind others.
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
    ],
    { stdio: 'ignore', detached: true },
  ).unref();
  // If the window never opens, do not stay running unseen.
  leaving = setTimeout(() => void quit(), 60_000);
}
