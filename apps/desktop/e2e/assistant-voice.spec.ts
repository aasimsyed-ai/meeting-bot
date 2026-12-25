import { expect, test } from '@playwright/test';
import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { COMMAND_FILES } from '../src/main/assistant/speech';
import { launch, nav, onboard, tempDir } from './app';

// Needs the Standard speech model and a 16 kHz recording of "Set the volume to thirty".
const models = process.env.MEETING_ASSISTANT_TEST_COMMAND_MODELS;
const wav = process.env.MEETING_ASSISTANT_TEST_COMMAND_WAV;

test('a spoken command goes from the microphone to being done', async () => {
  test.skip(!models || !wav, 'needs a speech model and a recording');
  const dataDir = tempDir('ma-voice-');
  const root = join(dataDir, 'models');
  mkdirSync(root, { recursive: true });
  for (const f of COMMAND_FILES) {
    const name = f.kind === 'archive' ? f.dir! : f.fileName!;
    cpSync(join(models!, name), join(root, name), { recursive: true });
    writeFileSync(join(root, `.${f.id}.installed`), f.sha256);
  }
  const { app, win } = await launch({
    dataDir,
    env: { MEETING_ASSISTANT_TEST_MIC_AUDIO: wav! },
  });
  try {
    await onboard(win);
    await nav(win, 'Assistant').click();
    await win.getByRole('switch', { name: 'Voice assistant' }).click();
    await win.getByRole('button', { name: 'Talk' }).click();
    await expect(win.getByRole('region', { name: 'Recent' })).toContainText(
      'Volume is at 30 percent.',
      { timeout: 40_000 },
    );
  } finally {
    await app.close();
  }
});
