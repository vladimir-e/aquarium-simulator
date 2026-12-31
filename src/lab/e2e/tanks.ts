import { expect, type Page } from '@playwright/test';
import { SAMPLE_HOUR, dayOf } from '../../keeper/index.js';
import { openPreset, type PresetId } from '../../presets/index.js';
import { hourName } from '../tank/figures.js';

/** A small tank that somebody lives in: where a test needs one with a lamp, a heater and fish or shrimp, and no more. */
export const LIVED_IN = 'nano-shrimp' satisfies PresetId;

/** The day a tank opens on, and so many days after it. */
export const dayFrom = (id: PresetId, days = 0): string => `Day ${dayOf(openPreset(id).state.tick + SAMPLE_HOUR) + days}`;

export async function open(page: Page, id: PresetId): Promise<void> {
  await page.goto(`/#/tank/${id}`);
  await expect(page.getByText('2:00 pm')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play' })).toBeEnabled();
}

export async function stepUntilDark(page: Page, id: PresetId): Promise<void> {
  const { startHour, duration } = openPreset(id).state.equipment.light.schedule;
  for (let hour = SAMPLE_HOUR; hour % 24 !== (startHour + duration) % 24; hour++) {
    await expect(page.locator('main[data-night]')).toHaveCount(0);
    await page.getByRole('button', { name: 'Step one hour' }).click();
    await expect(page.getByText(hourName((hour + 1) % 24).replace(' ', ':00 '))).toBeVisible();
  }
  await expect(page.locator('main[data-night]')).toHaveCount(1);
}

export async function act(page: Page, name: string, confirm: string): Promise<void> {
  await page.getByRole('button', { name: /more$/ }).click();
  await page.getByRole('button', { name: new RegExp(`^${name}\\b`) }).click();
  await page.getByRole('button', { name: confirm, exact: true }).click();
}

/** An empty tank with fish just put in it. Nothing is wrong with it yet, so a water change is what it wants first. */
export async function openStocked(page: Page): Promise<void> {
  await open(page, 'bare');
  await act(page, 'Add fish', 'Put them in');
}
