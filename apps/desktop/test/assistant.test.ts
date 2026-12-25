import { describe, expect, it, vi } from 'vitest';
import type Anthropic from '@anthropic-ai/sdk';
import { bestMatch } from '../src/main/assistant/apps';
import { Assistant, type AssistantDeps, type VoiceInput } from '../src/main/assistant/assistant';
import { Brain, type MessagesClient } from '../src/main/assistant/brain';
import { afterWakeWord, isStop, parseCommand, yesOrNo } from '../src/main/assistant/commands';
import { keyCodes } from '../src/main/assistant/keys';
import { TestDesktop } from '../src/main/assistant/test-desktop';
import type { AssistantSettings, AssistantStatus } from '../src/shared/types';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { COMMAND_FILES, commandModel } from '../src/main/assistant/speech';
import { ASR_MODELS, type ModelFile } from '../src/main/transcription/models';
import { tick, waitFor } from './helpers';

describe('simple commands, understood without AI', () => {
  const one = (s: string) => {
    const a = parseCommand(s);
    return a?.length === 1 ? a[0] : a;
  };
  it.each([
    ['Open Chrome.', { type: 'openApp', name: 'chrome' }],
    [
      'Can you please open Visual Studio Code for me?',
      { type: 'openApp', name: 'visual studio code' },
    ],
    ['Open YouTube', { type: 'openUrl', url: 'https://www.youtube.com/' }],
    ['Go to example.com', { type: 'openUrl', url: 'https://example.com' }],
    ['Open display settings', { type: 'openSettings', uri: 'ms-settings:display' }],
    ['Open Wi-Fi settings', { type: 'openSettings', uri: 'ms-settings:network-wifi' }],
    ['Open settings', { type: 'openSettings', uri: 'ms-settings:' }],
    [
      'Search for cats and dogs',
      { type: 'openUrl', url: 'https://www.google.com/search?q=cats%20and%20dogs' },
    ],
    [
      'Search YouTube for piano music',
      { type: 'openUrl', url: 'https://www.youtube.com/results?search_query=piano%20music' },
    ],
    [
      'Search for piano music on YouTube',
      { type: 'openUrl', url: 'https://www.youtube.com/results?search_query=piano%20music' },
    ],
    ['Set the volume to 30%', { type: 'volume', level: 30 }],
    ['Volume up', { type: 'volume', delta: 10 }],
    ['Turn the volume down by twenty', { type: 'volume', delta: -20 }],
    ['Turn down the volume', { type: 'volume', delta: -10 }],
    ['Mute', { type: 'volume', mute: true }],
    ['Increase brightness', { type: 'brightness', delta: 10 }],
    ['Turn on Bluetooth', { type: 'switch', name: 'bluetooth', on: true }],
    ['Turn Wi-Fi off', { type: 'switch', name: 'wifi', on: false }],
    ['Switch to dark mode', { type: 'switch', name: 'dark mode', on: true }],
    ['Turn on light mode', { type: 'switch', name: 'dark mode', on: false }],
    ['Close Notepad', { type: 'window', kind: 'close', name: 'notepad' }],
    ['Close this window', { type: 'window', kind: 'close', name: null }],
    ['Switch to Excel', { type: 'window', kind: 'focus', name: 'excel' }],
    ['Open a new tab', { type: 'keys', combo: 'ctrl+t' }],
    ['Press Control S', { type: 'keys', combo: 'control+s' }],
    ['Press enter', { type: 'keys', combo: 'enter' }],
    ['Type Hello, how are you?', { type: 'typeText', text: 'Hello, how are you' }],
    ['Lock my computer', { type: 'power', kind: 'lock' }],
    ['Shut down', { type: 'power', kind: 'shutdown' }],
    ['Take a screenshot', { type: 'saveScreenshot' }],
    ['Start taking notes', { type: 'notes', start: true }],
    ['What time is it?', { type: 'time' }],
  ])('%s', (said, want) => expect(one(said)).toMatchObject(want));

  it('does several things in order', () => {
    expect(parseCommand('Open Notepad and type buy milk and eggs')).toMatchObject([
      { type: 'openApp', name: 'notepad' },
      { type: 'typeText', text: 'buy milk and eggs' },
    ]);
    expect(parseCommand('Type hello there and press enter')).toMatchObject([
      { type: 'typeText', text: 'hello there' },
      { type: 'keys', combo: 'enter' },
    ]);
    expect(parseCommand('Mute, then open Spotify.')).toMatchObject([
      { type: 'volume', mute: true },
      { type: 'openApp', name: 'spotify' },
    ]);
  });

  it('searches in the browser that was named', () => {
    expect(parseCommand('Open Chrome and search for flights to Dubai')).toMatchObject([
      {
        type: 'openUrl',
        browser: 'chrome',
        url: 'https://www.google.com/search?q=flights%20to%20Dubai',
      },
    ]);
  });

  it.each([
    'Write an email to Sam saying I am late',
    'Open the PDF that I downloaded yesterday',
    'Search my inbox for the invoice',
    'Send the report to Priya',
    'Open Chrome and book a table for two',
    'Turn on the kitchen lights',
    'Delete the last file',
    '',
  ])('leaves the rest alone instead of guessing: %s', (s) => expect(parseCommand(s)).toBeNull());

  it('knows the wake words, stop, yes and no', () => {
    expect(afterWakeWord('Hey, computer. Open Chrome.')).toBe('Open Chrome.');
    expect(afterWakeWord('Hey computer')).toBe('');
    expect(afterWakeWord('My computer is slow')).toBeNull();
    expect(isStop('Stop.')).toBe(true);
    expect(isStop('Stop the music')).toBe(false);
    expect(yesOrNo('Yes, please.')).toBe(true);
    expect(yesOrNo("No, don't.")).toBe(false);
    expect(yesOrNo('Yesterday was fine')).toBeNull();
    expect(yesOrNo('No idea what it is doing')).toBeNull();
  });
});

describe('finding apps and keys', () => {
  const apps = [
    'Google Chrome',
    'Microsoft Edge',
    'Word',
    'WordPad',
    'Excel',
    'Notepad',
    'Notepad++',
    'Visual Studio Code',
    'Spotify',
    'Uninstall Spotify',
    'Calculator',
  ].map((name) => ({ name, id: name }));
  it.each([
    ['chrome', 'Google Chrome'],
    ['word', 'Word'],
    ['note pad', 'Notepad'],
    ['VS Code', 'Visual Studio Code'],
    ['spotify', 'Spotify'],
    ['Spotifi', 'Spotify'],
    ['calc', 'Calculator'],
  ])('%s is %s', (said, want) => expect(bestMatch(said, apps)?.name).toBe(want));
  it('says so when nothing is close', () => {
    expect(bestMatch('photoshop', apps)).toBeNull();
    expect(bestMatch('', apps)).toBeNull();
  });
  it('turns key names into Windows codes', () => {
    expect(keyCodes('ctrl+shift+T')).toEqual([0x11, 0x10, 0x54]);
    expect(keyCodes('Return')).toEqual([0x0d]);
    expect(keyCodes('ctrl++')).toEqual([0x11, 0xbb]);
    expect(keyCodes('F11')).toEqual([0x7a]);
    expect(() => keyCodes('hyper+x')).toThrow('Unknown key');
  });
});

class FakeVoice implements VoiceInput {
  on: Parameters<VoiceInput['open']>[0] | null = null;
  opens = 0;
  pending: string | null = null;
  async open(on: Parameters<VoiceInput['open']>[0]) {
    this.on = on;
    this.opens++;
  }
  quietMs() {
    return 10_000;
  }
  async close() {
    if (this.pending) this.on?.text(this.pending);
    this.pending = null;
    this.on = null;
  }
  dispose() {}
}

function make(over: Partial<AssistantDeps> = {}, settings: Partial<AssistantSettings> = {}) {
  const desktop = new TestDesktop();
  const voice = new FakeVoice();
  const seen: AssistantStatus[] = [];
  const s: AssistantSettings = {
    enabled: true,
    shortcut: 'F9',
    handsFree: false,
    smart: false,
    speak: false,
    ...settings,
  };
  const assistant = new Assistant({
    desktop,
    voice,
    brain: null,
    settings: () => s,
    hasClaudeKey: () => true,
    speechReady: () => true,
    shortcutOk: () => true,
    notes: { active: () => false, start: async () => undefined, stop: async () => undefined },
    emit: (x) => void seen.push(x),
    now: () => new Date('2026-12-25T10:00:00Z'),
    timings: { settle: 20, settleMax: 100, nothing: 80, confirm: 200 },
    ...over,
  });
  return { assistant, desktop, voice, seen, s };
}

describe('listening and doing', () => {
  it('hears a command, waits for the end of it, and does it', async () => {
    const { assistant, desktop, voice } = make();
    await assistant.toggle();
    expect(assistant.status().state).toBe('listening');
    voice.on!.text('Set the volume');
    voice.on!.text('to 40.');
    await waitFor(() => assistant.status().history.length === 1);
    expect(desktop.log).toEqual(['volume {"type":"volume","level":40}']);
    expect(assistant.status()).toMatchObject({
      state: 'idle',
      message: 'Volume is at 40 percent.',
    });
    expect(voice.on).toBeNull();
  });

  it('keeps words that arrive only when the microphone closes', async () => {
    const { assistant, desktop, voice } = make();
    await assistant.toggle();
    voice.pending = 'Mute.';
    await assistant.toggle();
    expect(desktop.log).toEqual(['volume {"type":"volume","mute":true}']);
  });

  it('gives up quietly when nothing is said', async () => {
    const { assistant, desktop } = make();
    await assistant.toggle();
    await waitFor(() => assistant.status().state === 'idle');
    expect(assistant.status()).toMatchObject({ message: 'I did not hear anything.', history: [] });
    expect(desktop.log).toEqual([]);
  });

  it('asks before shutting down, and no means no', async () => {
    const { assistant, desktop, voice } = make();
    const run = assistant.run('Shut down the computer', true);
    await waitFor(() => assistant.status().state === 'confirm');
    await waitFor(() => voice.on !== null);
    voice.on!.text('No.');
    await run;
    expect(desktop.log).toEqual([]);
    expect(assistant.status().message).toBe('Okay, I left it on.');

    const again = assistant.run('Shut down the computer');
    await waitFor(() => assistant.status().state === 'confirm');
    assistant.confirm(true);
    await again;
    expect(desktop.log).toEqual(['power shutdown']);
  });

  it('treats an unanswered question as no', async () => {
    const { assistant, desktop } = make();
    await assistant.run('Restart my computer');
    expect(desktop.log).toEqual([]);
  });

  it('hands-free does nothing until it hears the wake words', async () => {
    const { assistant, desktop, voice } = make({}, { handsFree: true });
    await assistant.syncHandsFree();
    expect(assistant.status().handsFree).toBe(true);
    voice.on!.text('Shut down the computer');
    voice.on!.text('Mute');
    await tick(60);
    expect(desktop.log).toEqual([]);
    voice.on!.text('Hey computer, mute.');
    await waitFor(() => desktop.log.length === 1);
    await waitFor(() => assistant.status().handsFree);
    expect(voice.on).not.toBeNull();
  });

  it('hands-free rests while meeting notes are being taken', async () => {
    let active = false;
    const { assistant, voice } = make(
      {
        notes: { active: () => active, start: async () => undefined, stop: async () => undefined },
      },
      { handsFree: true },
    );
    await assistant.syncHandsFree();
    expect(voice.on).not.toBeNull();
    active = true;
    await assistant.syncHandsFree();
    expect(voice.on).toBeNull();
  });

  it('uses the AI only when it is turned on and only for what it does not know', async () => {
    const brain = { run: vi.fn(async () => 'All done.'), forget: () => undefined };
    const off = make({ brain });
    await off.assistant.run('Book a table for two');
    expect(brain.run).not.toHaveBeenCalled();
    expect(off.assistant.status().ok).toBe(false);

    const on = make({ brain }, { smart: true });
    await on.assistant.run('Mute');
    expect(brain.run).not.toHaveBeenCalled();
    await on.assistant.run('Book a table for two');
    await on.assistant.run('Open missing thing');
    expect(brain.run).toHaveBeenCalledTimes(2);
    expect(on.assistant.status().message).toBe('All done.');
  });

  it('stops a job when the shortcut is pressed again', async () => {
    const brain = {
      run: (_c: string, r: { signal: AbortSignal }) =>
        new Promise<string>((_res, rej) =>
          r.signal.addEventListener('abort', () => rej(new Error('aborted'))),
        ),
      forget: () => undefined,
    };
    const { assistant } = make({ brain }, { smart: true });
    const run = assistant.run('Sort out my files');
    await waitFor(() => assistant.status().state === 'working');
    await assistant.toggle();
    await run;
    expect(assistant.status()).toMatchObject({ state: 'idle', message: 'Stopped.' });
  });
});

type Block = Record<string, unknown>;
type Params = Anthropic.Beta.MessageCreateParamsNonStreaming;

/** A pretend Claude that plays back turns and records what it was sent. */
function script(turns: { stop?: string; content: Block[] }[]) {
  const sent: Params[] = [];
  const client = {
    beta: {
      messages: {
        create: async (p: Params) => {
          sent.push(structuredClone(p));
          const t = turns.shift()!;
          return {
            stop_reason:
              t.stop ?? (t.content.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn'),
            content: t.content,
          };
        },
      },
    },
  } as unknown as MessagesClient;
  return { client, sent };
}
let n = 0;
const use = (name: string, input: object = {}, computer = true): Block => ({
  type: 'tool_use',
  id: `t${++n}`,
  name,
  input,
  ...(computer ? { toolset_name: 'computer' } : {}),
});
const say = (text: string): Block => ({ type: 'text', text });

describe('bigger jobs through Claude', () => {
  const run = (confirm = async () => true) => ({
    signal: new AbortController().signal,
    confirm: vi.fn(confirm),
    progress: () => undefined,
  });
  const results = (p: Params) =>
    p.messages.at(-1)!.content as Anthropic.Beta.BetaToolResultBlockParam[];

  it('looks, clicks the right place, and reports back', async () => {
    const desktop = new TestDesktop();
    const { client, sent } = script([
      { content: [use('screenshot')] },
      { content: [use('left_click', { coordinate: [250, 250] }), use('type', { text: 'hi' })] },
      { content: [say('I typed it.')] },
    ]);
    const reply = await new Brain(desktop, async () => client).run('type hi in the box', run());
    expect(reply).toBe('I typed it.');
    expect(desktop.log).toEqual([
      'screenshot',
      'mouse {"op":"click","button":"left","count":1,"at":{"x":0.25,"y":0.5}}',
      'type hi',
    ]);
    for (const r of results(sent[2]!)) expect(r.toolset_name).toBe('computer');
    expect(results(sent[1]!)[0]!.content).toMatchObject([{ type: 'image' }]);
  });

  it('never runs a script the user did not approve', async () => {
    const desktop = new TestDesktop();
    const { client, sent } = script([
      {
        content: [use('run_powershell', { script: 'Remove-Item x', purpose: 'Delete x?' }, false)],
      },
      { content: [say('Okay, I left it.')] },
    ]);
    const r = run(async () => false);
    await new Brain(desktop, async () => client).run('delete x', r);
    expect(r.confirm).toHaveBeenCalledWith({ question: 'Delete x?', detail: 'Remove-Item x' });
    expect(desktop.log).toEqual([]);
    expect(results(sent[1]!)[0]!.content).toContain('said no');
  });

  it('stops when the user moves the mouse', async () => {
    const desktop = new TestDesktop();
    const { client } = script([
      { content: [use('screenshot'), use('left_click', { coordinate: [100, 100] })] },
      { content: [use('left_click', { coordinate: [200, 100] })] },
    ]);
    const mouse = desktop.mouse.bind(desktop);
    desktop.mouse = async (op) => {
      await mouse(op);
      setTimeout(() => (desktop.mouseAt = { x: 0.9, y: 0.9 }), 0);
    };
    const slow: MessagesClient = {
      beta: {
        messages: {
          create: async (p) => {
            await tick(10);
            return client.beta.messages.create(p);
          },
        },
      },
    };
    await expect(new Brain(desktop, async () => slow).run('x', run())).rejects.toThrow(
      'moved the mouse',
    );
    expect(desktop.log.filter((l) => l.startsWith('mouse'))).toHaveLength(1);
  });

  it('skips the rest of a turn after a failed step, and answers every step', async () => {
    const desktop = new TestDesktop();
    const { client, sent } = script([
      { content: [use('left_click', { coordinate: [1, 1] }), use('type', { text: 'secret' })] },
      { content: [use('open_url', { url: 5 }, false)] },
      { content: [say('That did not work.')] },
    ]);
    await new Brain(desktop, async () => client).run('x', run());
    expect(desktop.log).toEqual([]);
    expect(results(sent[1]!).map((r) => r.is_error)).toEqual([true, true]);
    expect(results(sent[1]!)[1]!.content).toBe(
      'Not executed: an earlier computer action in this turn failed.',
    );
    expect(results(sent[2]!)[0]!.is_error).toBe(true);
  });

  it('remembers the last command for a follow-up, but not after a refusal', async () => {
    const { client, sent } = script([
      { content: [say('Done.')] },
      { content: [say('Bigger now.')] },
      { stop: 'refusal', content: [] },
      { content: [say('Hello.')] },
    ]);
    const brain = new Brain(new TestDesktop(), async () => client);
    await brain.run('make it big', run());
    await brain.run('bigger', run());
    expect(sent[1]!.messages).toHaveLength(3);
    await expect(brain.run('no', run())).rejects.toThrow('cannot help');
    await brain.run('hi', run());
    expect(sent[3]!.messages).toHaveLength(1);
  });
});

describe('speech for commands', () => {
  it('needs only speech detection and one recognizer, and prefers the chosen one', () => {
    const root = mkdtempSync(join(tmpdir(), 'ma-command-speech-'));
    const install = (f: ModelFile) => {
      mkdirSync(join(root, f.dir ?? ''), { recursive: true });
      if (f.fileName) writeFileSync(join(root, f.fileName), 'x');
      writeFileSync(join(root, `.${f.id}.installed`), f.sha256);
    };
    expect(commandModel(root, 'parakeet-v3')).toBeNull();
    expect(COMMAND_FILES.map((f) => f.id)).toEqual(['vad', 'moonshine-base-en']);
    COMMAND_FILES.forEach(install);
    expect(commandModel(root, 'parakeet-v3')).toBe('moonshine-base-en');
    install(ASR_MODELS['parakeet-v3']);
    expect(commandModel(root, 'parakeet-v3')).toBe('parakeet-v3');
    // A copy installed before upstream replaced the file keeps working after an app update.
    const f = ASR_MODELS['parakeet-v3'];
    writeFileSync(join(root, `.${f.id}.installed`), f.earlier![0]!);
    expect(commandModel(root, 'parakeet-v3')).toBe('parakeet-v3');
    writeFileSync(join(root, `.${f.id}.installed`), 'something else');
    expect(commandModel(root, 'parakeet-v3')).toBe('moonshine-base-en');
  });
});
