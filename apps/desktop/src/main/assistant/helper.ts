import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { AssistantError } from './types';

/** Always the Windows PowerShell that ships with Windows, never one found on the PATH. */
export function powershellPath(): string {
  return join(
    process.env.SystemRoot ?? 'C:\\Windows',
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe',
  );
}

interface Answer {
  id: number;
  ok: boolean;
  result?: unknown;
  error?: string;
}

const MESSAGES: Record<string, string> = {
  blocked: 'Windows did not let me do that. The app in front may be running as administrator.',
  no_sound_device: 'I could not find a speaker or headphones to change.',
  no_brightness: 'This screen does not let apps change its brightness.',
  no_radio: 'This computer does not seem to have that.',
  radio_denied: 'Windows did not let me change that.',
};

/** Keeps one PowerShell helper running and sends it requests, one line of JSON each. */
export class WindowsHelper {
  private child: ChildProcessWithoutNullStreams | null = null;
  private ready: Promise<void> | null = null;
  private waiting = new Map<
    number,
    { resolve: (v: unknown) => void; reject: (e: Error) => void }
  >();
  private next = 1;

  constructor(private readonly scriptPath: string) {}

  private start(): Promise<void> {
    if (this.ready) return this.ready;
    this.ready = new Promise<void>((resolve, reject) => {
      const child = spawn(
        powershellPath(),
        ['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', this.scriptPath],
        { windowsHide: true },
      );
      this.child = child;
      let errors = '';
      child.stderr.on('data', (d) => (errors = (errors + String(d)).slice(-2000)));
      child.stdin.on('error', () => undefined);
      this.waiting.set(0, { resolve: () => resolve(), reject });
      createInterface({ input: child.stdout }).on('line', (line) => this.answer(line));
      const ended = (detail: string) => {
        if (this.child !== child) return;
        this.child = null;
        this.ready = null;
        for (const w of this.waiting.values()) w.reject(new Error(`helper ended: ${detail}`));
        this.waiting.clear();
      };
      child.on('error', (e) => ended(e.message));
      child.on('exit', (code) => ended(`${code} ${errors}`));
    });
    return this.ready;
  }

  private answer(line: string): void {
    let a: Answer;
    try {
      a = JSON.parse(line) as Answer;
    } catch {
      return;
    }
    const w = this.waiting.get(a.id);
    this.waiting.delete(a.id);
    if (a.ok) w?.resolve(a.result);
    else {
      const known = MESSAGES[a.error ?? ''];
      w?.reject(known ? new AssistantError(known) : new Error(a.error ?? 'helper failed'));
    }
  }

  async call<T = void>(op: string, args: Record<string, unknown> = {}, timeoutMs = 20_000) {
    await this.start();
    const id = this.next++;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        reject(new Error(`helper timeout: ${op}`));
        // Whatever it was doing must not finish later, on top of something else.
        this.stop();
      }, timeoutMs);
      const done = () => clearTimeout(timer);
      this.waiting.set(id, {
        resolve: (v) => (done(), resolve(v as T)),
        reject: (e) => (done(), reject(e)),
      });
      this.child!.stdin.write(`${JSON.stringify({ id, op, ...args })}\n`);
    });
  }

  get running(): boolean {
    return this.child !== null;
  }

  stop(): void {
    this.child?.kill();
  }
}
