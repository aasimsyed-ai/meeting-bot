import { expect, test } from '@playwright/test';
import { axe, launch, nav, onboard, shot } from './app';

test('the assistant is off at first, then does and confirms typed commands', async () => {
  const { app, win } = await launch();
  try {
    await onboard(win);
    await nav(win, 'Assistant').click();
    const on = win.getByRole('switch', { name: 'Voice assistant' });
    await expect(on).toHaveAttribute('aria-checked', 'false');
    await expect(win.getByLabel('Type a command')).toHaveCount(0);
    await on.click();

    const box = win.getByLabel('Type a command');
    await box.fill('Set the volume to 30');
    await box.press('Enter');
    await expect(win.getByRole('region', { name: 'Recent' })).toContainText(
      'Volume is at 30 percent.',
    );

    await box.fill('Shut down the computer');
    await box.press('Enter');
    await expect(win.getByRole('button', { name: 'Yes, go ahead' })).toBeVisible();
    // The small window shows the same question.
    await expect.poll(() => app.windows().some((w) => w.url().includes('overlay'))).toBe(true);
    const overlay = app.windows().find((w) => w.url().includes('overlay'))!;
    await expect(
      overlay.getByText('Shut down the computer? Unsaved work may be lost.'),
    ).toBeVisible();
    await shot(overlay, '17-assistant-question');
    await overlay.getByRole('button', { name: 'No', exact: true }).dispatchEvent('click');
    await expect(win.getByRole('region', { name: 'Recent' })).toContainText('Okay, I left it on.');

    await box.fill('Book a table for two');
    await box.press('Enter');
    await expect(win.getByRole('region', { name: 'Recent' })).toContainText(
      'Turn on Smart control',
    );

    await win.getByRole('switch', { name: 'Smart control' }).click();
    await expect(win.getByLabel('Claude API key')).toBeVisible();
    await shot(win, '16-assistant');
    expect(await axe(win)).toEqual([]);
  } finally {
    await app.close();
  }
});
