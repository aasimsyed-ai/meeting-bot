import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { WindowsHelper } from '../src/main/assistant/helper';

/** The real Windows helper script, on a real Windows machine (CI runs this). */
describe.runIf(process.platform === 'win32')('Windows helper', () => {
  const helper = new WindowsHelper(join(__dirname, '../resources/assistant.ps1'));
  beforeAll(async () => {
    expect(await helper.call('ping', {}, 60_000)).toBe('pong');
  }, 90_000);
  afterAll(() => helper.stop());

  it('lists installed apps', async () => {
    const apps = await helper.call<{ name: string; id: string }[]>('apps', {}, 60_000);
    expect(apps.length).toBeGreaterThan(3);
    expect(apps.every((a) => a.name && a.id)).toBe(true);
  }, 70_000);

  it('opens, finds, types into and closes a window', async () => {
    type Win = { handle: string; pid: number; title: string; app: string };
    // A small text window of our own, so the test does not depend on which Notepad is installed.
    const form = `Add-Type -AssemblyName System.Windows.Forms
      $f = New-Object Windows.Forms.Form; $f.Text = 'Assistant test'; $f.TopMost = $true
      $t = New-Object Windows.Forms.TextBox; $t.Dock = 'Fill'
      $t.Add_TextChanged({ $f.Text = 'Assistant test ' + $t.Text }); $f.Controls.Add($t)
      $f.Add_Shown({ $f.Activate(); [void]$t.Focus() }); [void]$f.ShowDialog()`;
    const { spawn } = await import('node:child_process');
    const { powershellPath } = await import('../src/main/assistant/helper');
    const child = spawn(powershellPath(), [
      '-NoProfile',
      '-EncodedCommand',
      Buffer.from(form, 'utf16le').toString('base64'),
    ]);
    const find = async (title: string) => {
      for (let i = 0; i < 60; i++) {
        const list = (await helper.call<Win[] | null>('windows')) ?? [];
        const hit = list.find((w) => w.title.startsWith(title));
        if (hit) return hit;
        await new Promise((r) => setTimeout(r, 250));
      }
      throw new Error(`No window called ${title}`);
    };
    try {
      const win = await find('Assistant test');
      await helper.call('windowAct', { handle: win.handle, kind: 'focus' });
      await new Promise((r) => setTimeout(r, 500));
      await helper.call('text', { text: 'Caf\u00e9 \u20ac5' });
      await find('Assistant test Caf\u00e9 \u20ac5');
      // Select all, then type over it: proves key combinations work.
      await helper.call('keys', { vks: [0x24], repeat: 1, holdMs: 0 });
      await helper.call('keys', { vks: [0x10, 0x23], repeat: 1, holdMs: 0 });
      await helper.call('text', { text: 'ok' });
      await find('Assistant test ok');
      await helper.call('windowAct', { handle: win.handle, kind: 'close' });
      const closed = await new Promise<boolean>((resolve) => {
        if (child.exitCode !== null) return resolve(true);
        child.on('exit', () => resolve(true));
        setTimeout(() => resolve(false), 8000);
      });
      expect(closed).toBe(true);
    } finally {
      child.kill();
    }
  }, 90_000);

  it('moves the mouse to a part of the screen', async () => {
    await helper.call('mouse', { kind: 'move', at: { x: 0.25, y: 0.5 }, modifiers: [] });
    await helper.call('mouse', {
      kind: 'scroll',
      direction: 'down',
      amount: 2,
      modifiers: [],
    });
  });

  it('switches dark mode on and off', async () => {
    await helper.call('dark', { on: true });
    await helper.call('dark', { on: false });
  });

  it('answers in plain words when the computer cannot do something', async () => {
    // Build machines have no screen brightness control.
    await expect(helper.call('brightness', { level: 50 })).rejects.toThrow('brightness');
    await expect(helper.call('nonsense')).rejects.toThrow('unknown_op');
    expect(await helper.call('ping')).toBe('pong');
  });
});
