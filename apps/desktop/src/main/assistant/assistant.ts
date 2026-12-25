import type { AssistantSettings, AssistantStatus } from '../../shared/types';
import { log } from '../log';
import type { Brain } from './brain';
import { afterWakeWord, isStop, parseCommand, yesOrNo } from './commands';
import { AssistantError, type Action, type ConfirmRequest, type Desktop } from './types';

/** The microphone and the on-device speech engine. */
export interface VoiceInput {
  /** Turn the microphone on. Audio is kept while the speech engine is still starting. */
  open(on: { text(text: string): void; failed(message: string): void }): Promise<void>;
  /** Milliseconds since something loud enough to be speech was heard. */
  quietMs(): number;
  /** Turn the microphone off. Resolves when everything said so far has been turned into text. */
  close(): Promise<void>;
  dispose(): void;
}

export interface AssistantDeps {
  desktop: Desktop | null;
  voice: VoiceInput | null;
  brain: Pick<Brain, 'run' | 'forget'> | null;
  settings: () => AssistantSettings;
  hasClaudeKey: () => boolean;
  speechReady: () => boolean;
  shortcutOk: () => boolean;
  notes: { active: () => boolean; start: () => Promise<void>; stop: () => Promise<void> };
  emit: (status: AssistantStatus) => void;
  now: () => Date;
  timings?: Partial<Timings>;
}

interface Timings {
  /** Silence after the last words that ends a command. */
  settle: number;
  /** Longest wait after the last words, for noisy rooms. */
  settleMax: number;
  /** Nothing said at all. */
  nothing: number;
  /** An unanswered question counts as no. */
  confirm: number;
}

const TIMINGS: Timings = { settle: 900, settleMax: 4000, nothing: 9000, confirm: 45_000 };
const HISTORY = 20;

/**
 * Hears a command, works out what it means and does it. Simple commands are handled on this
 * computer. Everything else goes to the AI, only when the user has turned that on.
 */
export class Assistant {
  private state: AssistantStatus['state'] = 'idle';
  private heard = '';
  private message = '';
  private ok = true;
  private question: { req: ConfirmRequest; answer: (yes: boolean) => void } | null = null;
  private history: AssistantStatus['history'] = [];
  private abort: AbortController | null = null;
  private nextId = 1;
  private micOn = false;
  /** Bumped whenever listening starts or ends, so late words and timers are ignored. */
  private session = 0;
  private lines: string[] = [];
  private timer: NodeJS.Timeout | null = null;
  private opening: Promise<void> = Promise.resolve();

  constructor(private readonly deps: AssistantDeps) {}

  private get t(): Timings {
    return { ...TIMINGS, ...this.deps.timings };
  }

  status(): AssistantStatus {
    return {
      supported: Boolean(this.deps.desktop),
      state: this.state,
      heard: this.heard,
      message: this.message,
      ok: this.ok,
      question: this.question?.req ?? null,
      shortcutOk: this.deps.shortcutOk(),
      speechReady: this.deps.speechReady(),
      handsFree: this.micOn && this.state === 'idle',
      history: this.history,
    };
  }

  private set(p: {
    state?: AssistantStatus['state'];
    heard?: string;
    message?: string;
    ok?: boolean;
  }): void {
    if (p.state !== undefined) this.state = p.state;
    if (p.heard !== undefined) this.heard = p.heard;
    if (p.message !== undefined) this.message = p.message;
    if (p.ok !== undefined) this.ok = p.ok;
    this.deps.emit(this.status());
  }

  private get busy(): boolean {
    return this.state === 'thinking' || this.state === 'working' || this.state === 'confirm';
  }

  // ------------------------------------------------------------------ listening

  /** The shortcut: start listening, finish speaking, or stop what is being done. */
  async toggle(): Promise<void> {
    if (this.busy) this.stop();
    else if (this.state === 'listening') await this.finishListening();
    else await this.listen();
  }

  async listen(): Promise<void> {
    const { desktop, voice } = this.deps;
    if (!desktop || !voice || this.busy || this.state === 'listening') return;
    if (!this.deps.speechReady()) {
      this.finish(
        '',
        'The speech engine is not downloaded yet. You can get it on the Assistant page.',
        false,
      );
      return;
    }
    desktop.hush();
    this.lines = [];
    this.session++;
    this.set({ state: 'listening', heard: '', message: '', ok: true });
    this.waitForSpeech(Date.now());
    await this.openMic();
  }

  private async openMic(): Promise<void> {
    const voice = this.deps.voice;
    if (!voice || this.micOn) return;
    this.micOn = true;
    this.opening = voice
      .open({
        text: (t) => this.onText(t),
        failed: (m) => {
          this.micOn = false;
          log.warn('assistant_voice_failed', { message: m });
          if (this.state === 'listening') this.finish('', m, false);
          else this.set({});
        },
      })
      .catch((err: unknown) => {
        this.micOn = false;
        log.error('assistant_voice_failed', { error: err instanceof Error ? err : String(err) });
        if (this.state === 'listening')
          this.finish('', 'I could not start listening. Check your microphone.', false);
      });
    await this.opening;
  }

  private async closeMic(): Promise<void> {
    if (!this.micOn) return;
    await this.opening;
    if (!this.micOn) return;
    this.micOn = false;
    await this.deps.voice?.close();
  }

  private wait(ms: number, then: () => void): void {
    if (this.timer) clearTimeout(this.timer);
    const session = this.session;
    this.timer = setTimeout(() => {
      if (session === this.session) then();
    }, ms);
  }

  /** Gives up when nothing is said, but never in the middle of one long sentence. */
  private waitForSpeech(since: number): void {
    this.wait(this.t.nothing, () => {
      const talking = (this.deps.voice?.quietMs() ?? Infinity) < this.t.settle;
      if (talking && Date.now() - since < 30_000) this.waitForSpeech(since);
      else void this.finishListening();
    });
  }

  private onText(text: string): void {
    if (this.state === 'listening') {
      this.lines.push(text);
      this.set({ heard: this.lines.join(' ') });
      this.settle(Date.now());
    } else if (this.state === 'confirm') {
      const answer = yesOrNo(afterWakeWord(text) ?? text);
      if (answer !== null) this.question?.answer(answer);
    } else {
      // Hands-free: nothing counts until the wake words are said.
      const rest = afterWakeWord(text);
      if (rest === null) return;
      if (this.busy) {
        if (isStop(rest)) this.stop();
      } else if (this.deps.settings().handsFree && !this.deps.notes.active()) {
        void this.listen().then(() => {
          if (rest) this.onText(rest);
        });
      }
    }
  }

  /** Ends the command once the speaker has really stopped, not just paused between words. */
  private settle(since: number): void {
    this.wait(this.t.settle, () => {
      const quiet = (this.deps.voice?.quietMs() ?? Infinity) >= this.t.settle * 0.9;
      if (quiet || Date.now() - since >= this.t.settleMax) void this.finishListening();
      else this.settle(since);
    });
  }

  private async finishListening(): Promise<void> {
    if (this.state !== 'listening') return;
    const session = ++this.session;
    if (this.timer) clearTimeout(this.timer);
    // Closing turns the last words into text, which still arrive through onText.
    await this.closeMic();
    if (this.timer) clearTimeout(this.timer);
    if (this.state !== 'listening' || session !== this.session) return;
    const said = this.lines.join(' ').trim();
    const command = afterWakeWord(said) ?? said;
    if (!command) this.finish('', 'I did not hear anything.', false, false);
    else if (isStop(command)) this.finish(command, 'Okay.', true, false);
    else await this.run(command, true);
    await this.syncHandsFree();
  }

  /** Keeps the microphone on between commands only when hands-free is turned on. */
  async syncHandsFree(): Promise<void> {
    if (this.state === 'listening' || this.busy) return;
    const s = this.deps.settings();
    const want =
      Boolean(this.deps.desktop) &&
      s.enabled &&
      s.handsFree &&
      this.deps.speechReady() &&
      !this.deps.notes.active();
    if (want && !this.micOn) await this.openMic();
    else if (!want && this.micOn) await this.closeMic();
    this.set({});
  }

  // ------------------------------------------------------------------ doing

  stop(): void {
    this.deps.desktop?.hush();
    if (this.state === 'listening') {
      this.session++;
      this.finish('', 'Okay.', true, false);
      void this.closeMic().then(() => this.syncHandsFree());
      return;
    }
    this.question?.answer(false);
    this.abort?.abort();
  }

  confirm(yes: boolean): void {
    this.question?.answer(yes);
  }

  async run(command: string, spoken = false): Promise<void> {
    const { desktop, brain } = this.deps;
    if (!desktop || this.busy) return;
    this.session++;
    const text = command.trim();
    const ctrl = new AbortController();
    this.abort = ctrl;
    this.set({ state: 'thinking', heard: text, message: '', ok: true });
    const s = this.deps.settings();
    // Lets "Hey computer, stop" work while something is being done.
    if (spoken && s.handsFree) void this.openMic();
    const canThink = Boolean(brain) && s.smart && this.deps.hasClaudeKey();
    const confirm = (req: ConfirmRequest) => this.ask(req, spoken, ctrl.signal);
    try {
      const actions = parseCommand(text);
      let reply: string | null = null;
      if (actions) {
        this.set({ state: 'working' });
        try {
          reply = await this.perform(actions, desktop, ctrl.signal, confirm);
        } catch (err) {
          // An unknown app may be a website or something inside another app: worth a thought.
          const missing =
            err instanceof AssistantError && err.code === 'not_found' && actions.length === 1;
          if (!missing || !canThink) throw err;
        }
      }
      if (reply === null) {
        if (!canThink)
          throw new AssistantError(
            s.smart
              ? 'That one needs your Claude key. You can add it on the Assistant page.'
              : 'I do not know that command yet. Turn on Smart control for bigger jobs.',
          );
        this.set({ state: 'working', message: 'Thinking' });
        reply = await brain!.run(text, {
          signal: ctrl.signal,
          confirm,
          progress: (message) => {
            if (!ctrl.signal.aborted) this.set({ state: 'working', message });
          },
        });
      }
      this.finish(text, reply, true);
    } catch (err) {
      const stopped =
        ctrl.signal.aborted || (err instanceof AssistantError && err.code === 'stopped');
      if (!stopped)
        log.warn('assistant_command_failed', {
          error: err instanceof Error ? err.name : 'unknown',
        });
      this.finish(text, stopped && ctrl.signal.aborted ? 'Stopped.' : problem(err), stopped);
    } finally {
      this.abort = null;
    }
    if (!spoken) await this.syncHandsFree();
  }

  private finish(heard: string, message: string, ok: boolean, remember = true): void {
    if (this.timer) clearTimeout(this.timer);
    if (heard && remember)
      this.history = [
        { id: this.nextId++, heard, reply: message, ok, at: this.deps.now().toISOString() },
        ...this.history,
      ].slice(0, HISTORY);
    this.set({ state: 'idle', heard, message, ok });
    if (this.deps.settings().speak && message && message !== 'Okay.' && message !== 'Stopped.')
      this.deps.desktop?.speak(message);
  }

  private ask(req: ConfirmRequest, spoken: boolean, signal: AbortSignal): Promise<boolean> {
    if (signal.aborted) return Promise.resolve(false);
    return new Promise((resolve) => {
      const wasOpen = this.micOn;
      const timer = setTimeout(() => this.question?.answer(false), this.t.confirm);
      this.question = {
        req,
        answer: (yes) => {
          clearTimeout(timer);
          this.question = null;
          this.deps.desktop?.hush();
          this.set({ state: 'working', message: '' });
          const done = wasOpen ? Promise.resolve() : this.closeMic();
          void done.catch(() => undefined).then(() => resolve(yes));
        },
      };
      this.set({ state: 'confirm', message: req.question });
      if (this.deps.settings().speak) this.deps.desktop?.speak(req.question);
      if (spoken) void this.openMic();
    });
  }

  private async perform(
    actions: Action[],
    desktop: Desktop,
    signal: AbortSignal,
    confirm: (req: ConfirmRequest) => Promise<boolean>,
  ): Promise<string> {
    const said: string[] = [];
    for (const [i, a] of actions.entries()) {
      if (signal.aborted) throw new AssistantError('Stopped.', 'stopped');
      const reply = await this.act(a, desktop, confirm);
      said.push(reply);
      const next = actions[i + 1];
      // A new window needs a moment before keys can reach it.
      if (next && (a.type === 'openApp' || a.type === 'openUrl')) await sleep(1800, signal);
      else if (next) await sleep(250, signal);
    }
    return said.join(' ');
  }

  private async act(
    a: Action,
    desktop: Desktop,
    confirm: (req: ConfirmRequest) => Promise<boolean>,
  ): Promise<string> {
    switch (a.type) {
      case 'openApp':
        return `Opening ${await desktop.openApp(a.name)}.`;
      case 'openUrl':
        await desktop.openUrl(a.url, a.browser);
        return a.label;
      case 'openSettings':
        await desktop.openSettings(a.uri);
        return `Opening ${a.label}.`;
      case 'window': {
        const name = await desktop.window(a.kind, a.name);
        const verb = {
          close: 'Closed',
          minimize: 'Minimized',
          maximize: 'Maximized',
          focus: 'Here is',
        };
        return `${verb[a.kind]} ${name}.`;
      }
      case 'keys':
        await desktop.stepAside();
        await desktop.keys(a.combo, a.repeat);
        return a.label;
      case 'typeText':
        await desktop.stepAside();
        await desktop.typeText(a.text);
        return 'Typed it.';
      case 'volume': {
        const n = await desktop.volume(a);
        return a.mute === true ? 'Muted.' : `Volume is at ${n} percent.`;
      }
      case 'brightness':
        return `Brightness is at ${await desktop.brightness(a)} percent.`;
      case 'switch':
        await desktop.setSwitch(a.name, a.on);
        return `Turned ${a.name} ${a.on ? 'on' : 'off'}.`;
      case 'power': {
        if (a.kind === 'restart' || a.kind === 'shutdown') {
          const what = a.kind === 'restart' ? 'Restart' : 'Shut down';
          if (!(await confirm({ question: `${what} the computer? Unsaved work may be lost.` })))
            return 'Okay, I left it on.';
        }
        await desktop.power(a.kind);
        return {
          lock: 'Locked.',
          sleep: 'Going to sleep.',
          restart: 'Restarting.',
          shutdown: 'Shutting down.',
        }[a.kind];
      }
      case 'saveScreenshot':
        await desktop.saveScreenshot();
        return 'Saved a screenshot in your Pictures folder.';
      case 'notes':
        if (a.start) await this.deps.notes.start();
        else await this.deps.notes.stop();
        return a.start ? 'Taking notes.' : 'Stopped taking notes.';
      case 'time':
        return `It is ${this.deps.now().toLocaleString('en-US', {
          weekday: 'long',
          month: 'long',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
        })}.`;
    }
  }

  async dispose(): Promise<void> {
    this.session++;
    if (this.timer) clearTimeout(this.timer);
    this.question?.answer(false);
    this.abort?.abort();
    this.deps.voice?.dispose();
    this.deps.desktop?.dispose();
  }
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => (clearTimeout(t), resolve()), { once: true });
  });
}

/** Plain words for whatever went wrong. */
function problem(err: unknown): string {
  if (err instanceof AssistantError) return err.message;
  const status = (err as { status?: unknown })?.status;
  if (status === 401 || status === 403) return 'Claude did not accept your key. Please check it.';
  if (status === 429) return 'Claude is busy or your limit is reached. Try again in a minute.';
  if (status === 400) return 'Claude could not take that request. Your account may need credit.';
  if (err instanceof Error && /^APIConnection/.test(err.constructor.name))
    return 'I could not reach Claude. Check your internet connection.';
  return 'Something went wrong, so I stopped.';
}
