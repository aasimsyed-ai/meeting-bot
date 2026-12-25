import { chromium, expect, test } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { COMMAND_FILES } from '../src/main/assistant/speech';
import { axe, tempDir } from './app';

// The script edition: a real browser page, the real local server and speech engine, and a
// stand-in for the computer. Build it first with "pnpm build:lite".
const app = process.env.VOICE_ASSISTANT_APP ?? join(__dirname, '../out-lite/Voice Assistant/app');
const node = process.env.VOICE_ASSISTANT_NODE ?? process.execPath;
const models = process.env.MEETING_ASSISTANT_TEST_COMMAND_MODELS;
const wav = process.env.MEETING_ASSISTANT_TEST_COMMAND_WAV;
const channel = process.platform === 'win32' ? 'msedge' : undefined;

async function start(dataDir: string): Promise<{ url: string; child: ChildProcess }> {
  const child = spawn(node, [join(app, 'voice-assistant.mjs')], {
    env: {
      ...process.env,
      VOICE_ASSISTANT_DATA: dataDir,
      VOICE_ASSISTANT_PRETEND: '1',
      VOICE_ASSISTANT_NO_WINDOW: '1',
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const url = await new Promise<string>((resolve, reject) => {
    createInterface({ input: child.stdout! }).on('line', (l) => {
      if (l.startsWith('http://')) resolve(l);
    });
    child.on('exit', () => reject(new Error('it did not start')));
  });
  return { url, child };
}

test.skip(!existsSync(join(app, 'voice-assistant.mjs')), 'needs pnpm build:lite');

test('typed commands work, questions are asked, and closing the window ends it', async () => {
  const { url, child } = await start(tempDir('va-'));
  const browser = await chromium.launch({ channel });
  try {
    const page = await browser.newPage();
    await page.goto(url);
    await expect(page.getByText('one-time download')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Talk' })).toBeDisabled();
    const box = page.getByLabel('Type a command');
    const recent = page.getByRole('region', { name: 'Recent' });
    await box.fill('Set the volume to 30');
    await box.press('Enter');
    await expect(recent).toContainText('Volume is at 30 percent.');
    await box.fill('Shut down the computer');
    await box.press('Enter');
    await expect(page.getByRole('button', { name: 'Yes, go ahead' })).toBeVisible();
    await page.getByRole('button', { name: 'No', exact: true }).click();
    await expect(recent).toContainText('Okay, I left it on.');
    await page.getByLabel(/Smart control/).check();
    await expect(page.getByLabel('Claude API key')).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('lite.png'), fullPage: true });
    expect(await axe(page)).toEqual([]);
    await browser.close();
    const code = await new Promise((r) => child.on('exit', r));
    expect(code).toBe(0);
  } finally {
    await browser.close();
    child.kill();
  }
});

test('other websites and programs cannot use it', async () => {
  const { url, child } = await start(tempDir('va-'));
  try {
    const { origin, hash } = new URL(url);
    const secret = hash.slice(1);
    const post = (headers: Record<string, string>) =>
      fetch(`${origin}/run`, { method: 'POST', body: '"mute"', headers }).then((r) => r.status);
    expect(await post({})).toBe(403);
    expect(await post({ 'X-Secret': 'x'.repeat(secret.length) })).toBe(403);
    expect(await post({ 'X-Secret': secret, Origin: 'https://example.com' })).toBe(403);
    expect(await post({ 'X-Secret': secret })).toBe(200);
    expect(await (await fetch(origin)).text()).not.toContain(secret);
  } finally {
    child.kill();
  }
});

test('a spoken command goes from the microphone to being done', async () => {
  test.skip(!models || !wav, 'needs a speech model and a recording');
  const dataDir = tempDir('va-');
  const root = join(dataDir, 'models');
  mkdirSync(root, { recursive: true });
  for (const f of COMMAND_FILES) {
    const name = f.kind === 'archive' ? f.dir! : f.fileName!;
    cpSync(join(models!, name), join(root, name), { recursive: true });
    writeFileSync(join(root, `.${f.id}.installed`), f.sha256);
  }
  const { url, child } = await start(dataDir);
  const browser = await chromium.launch({
    channel,
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      `--use-file-for-fake-audio-capture=${wav}%noloop`,
    ],
  });
  try {
    const page = await browser.newPage();
    await page.goto(url);
    await page.getByRole('button', { name: 'Talk' }).click();
    await expect(page.getByRole('region', { name: 'Recent' })).toContainText(
      'Volume is at 30 percent.',
      { timeout: 60_000 },
    );
  } finally {
    await browser.close();
    child.kill();
  }
});
