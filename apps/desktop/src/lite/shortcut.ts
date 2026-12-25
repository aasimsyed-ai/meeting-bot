import { spawn, type ChildProcess } from 'node:child_process';
import { createInterface } from 'node:readline';
import { powershellPath } from '../main/assistant/helper';
import { keyCodes } from '../main/assistant/keys';

/** The key combination that works anywhere in Windows, watched by a second small script. */
export class Shortcut {
  private child: ChildProcess | null = null;
  ok = true;

  constructor(
    private readonly script: string,
    private readonly pressed: () => void,
    private readonly changed: () => void,
  ) {}

  set(shortcut: string): void {
    this.stop();
    const child = spawn(
      powershellPath(),
      [
        ...['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', this.script],
        keyCodes(shortcut.toLowerCase()).join(','),
        String(process.pid),
      ],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] },
    );
    this.child = child;
    createInterface({ input: child.stdout! }).on('line', (line) => {
      if (this.child !== child) return;
      if (line === 'pressed') this.pressed();
      else {
        this.ok = line === 'ready';
        this.changed();
      }
    });
    child.on('error', () => undefined);
    child.on('exit', () => {
      if (this.child !== child) return;
      this.child = null;
      this.ok = false;
      this.changed();
    });
  }

  stop(): void {
    const child = this.child;
    this.child = null;
    child?.kill();
  }
}
