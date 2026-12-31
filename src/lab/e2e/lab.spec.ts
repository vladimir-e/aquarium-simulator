import { expect, test } from '@playwright/test';
import { PRESETS } from '../../presets/index.js';

test('opens on the shelf, with every tank on it', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Pick a tank' })).toBeVisible();
  await expect(page.getByRole('listitem')).toHaveCount(PRESETS.length);
  for (const { id } of PRESETS) {
    const label = page.locator(`a[href$="/tank/${id}"] .shelf-label b`);
    const { x, y, width, height } = (await label.boundingBox())!;
    const link = await page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.closest('a')?.getAttribute('href'), [x + width / 2, y + height / 2] as const);
    expect(link).toContain(`/tank/${id}`);
  }
});

for (const { id, name } of PRESETS) {
  test(`${name} opens its plate and its name goes back`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto('/');
    await page.locator(`a[href$="/tank/${id}"]`).click();
    await expect(page.getByRole('heading', { name: 'Your hands' })).toBeVisible();
    await expect(page.getByText('2:00 pm')).toBeVisible();
    await page.getByRole('link', { name: /back to the shelf/ }).click();
    await expect(page.getByRole('heading', { name: 'Pick a tank' })).toBeVisible();
    expect(errors).toEqual([]);
  });
}

test('time moves on by the hour, at a speed and by the day', async ({ page }) => {
  await page.goto('/#/tank/nano-shrimp');
  await expect(page.getByText('2:00 pm')).toBeVisible();
  await page.getByRole('button', { name: 'Step one hour' }).click();
  await expect(page.getByText('3:00 pm')).toBeVisible();
  await expect(page.getByText('Day 151')).toBeVisible();
  await page.getByRole('button', { name: 'Forward 7 days' }).click();
  await expect(page.getByText('Day 158')).toBeVisible();
  await page.getByRole('button', { name: 'One day a second' }).click();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByText('Day 160')).toBeVisible();
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
});

test('the stage dims when the lamp goes off', async ({ page }) => {
  await page.goto('/#/tank/nano-shrimp');
  await expect(page.getByText('2:00 pm')).toBeVisible();
  await expect(page.locator('main[data-night]')).toHaveCount(0);
  for (const hour of [3, 4, 5, 6]) {
    await page.getByRole('button', { name: 'Step one hour' }).click();
    await expect(page.getByText(`${hour}:00 pm`)).toBeVisible();
  }
  await expect(page.locator('main[data-night]')).toHaveCount(1);
});

test('a tank in progress survives a reload, and can be started over', async ({ page }) => {
  await page.goto('/#/tank/nano-shrimp');
  await expect(page.getByText('2:00 pm')).toBeVisible();
  await page.getByRole('button', { name: 'Forward 1 day' }).click();
  await expect(page.getByText('Day 152')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
  await page.waitForTimeout(1300);
  await page.reload();
  await expect(page.getByText('Day 152')).toBeVisible();
  await page.getByRole('link', { name: /back to the shelf/ }).click();
  await page.getByRole('button', { name: 'Start over' }).click();
  await page.getByRole('button', { name: 'Put it back to day 151?' }).click();
  await expect(page.getByRole('button', { name: 'Start over' })).toHaveCount(0);
});
