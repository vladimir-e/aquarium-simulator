import { expect, test, type Locator, type Page } from '@playwright/test';
import { SAMPLE_HOUR } from '../../keeper/index.js';
import { openPreset } from '../../presets/index.js';
import { DAY, hourName } from '../figures.js';
import { dayFrom, open } from './tanks.js';

const ID = 'community';

/** No hand sets a device or the tap to what a stock cannot hold, so the tank is saved, set so in the save, and opened off it. */
async function openSetTo(page: Page, change: { heater?: object; tap?: number }): Promise<void> {
  await open(page, ID);
  await step(page, 1);
  const saved = (): Promise<boolean> =>
    page.evaluate(
      ([id, { heater, tap }]) =>
        new Promise<boolean>((done, fail) => {
          const opened = window.indexedDB.open('aquarium-lab');
          opened.onerror = (): void => fail(opened.error);
          opened.onsuccess = (): void => {
            const store = opened.result.transaction('tanks', 'readwrite').objectStore('tanks');
            const read = store.get(id);
            read.onsuccess = (): void => {
              if (!read.result) return done(false);
              const { equipment, environment } = read.result.tank.state;
              if (heater) Object.assign(equipment.heater, heater);
              if (tap !== undefined) environment.tapWaterTemperature = tap;
              store.put(read.result, id).onsuccess = (): void => done(true);
            };
          };
        }),
      [ID, change] as const
    );
  await expect.poll(saved).toBe(true);
  await page.reload();
  await expect(page.getByText(clock(1))).toBeVisible();
}

const clock = (hours: number): string => hourName((SAMPLE_HOUR + hours) % DAY).replace(' ', ':00 ');

/** Steps a tank to so many hours after it opened. */
async function step(page: Page, hours: number): Promise<void> {
  await page.getByRole('button', { name: 'Step one hour' }).click();
  await expect(page.getByText(clock(hours))).toBeVisible();
}

const faultOn = (page: Page): Locator => page.getByRole('region', { name: 'Fault in the simulation' });

test('a fault stands on the plate and over the page for as long as it comes, leads to its stock, and clears a day after it stops', async ({ page }) => {
  await openSetTo(page, { heater: { enabled: true, targetTemperature: 80, wattage: 1e5 } });
  const fault = faultOn(page);
  await expect(fault).toHaveCount(0);

  await step(page, 2);
  await expect(fault).toContainText('The simulation does not add up');
  await expect(fault).toContainText(/In the last hour the heater warmed the water \d+\s°F past 122\s°F/);
  await expect(fault).toContainText('It first came at 4 pm');
  await step(page, 3);
  await expect(fault).toContainText('since 4 pm');
  await expect(fault).toContainText('for 2 hours now');

  await fault.getByRole('button', { name: 'See temperature' }).click();
  const section = page.locator('[data-place="temp"]');
  await expect(section).toBeInViewport();
  await expect(section).toContainText('In the last hour the heater warmed the water');
  await expect(fault).toHaveCount(1);
  await expect(fault).toBeInViewport();
  await page.getByRole('button', { name: 'Whole tank' }).click();

  await page.getByRole('button', { name: /^Heater: / }).click();
  await page.getByRole('slider', { name: 'Holds' }).press('Home');
  await page.getByRole('button', { name: 'Set it so' }).click();
  await step(page, 4);
  await expect(fault).toContainText('At 5 pm');
  await expect(fault).toContainText('has not since');
  await page.getByRole('button', { name: 'Forward 1 day' }).click();
  await expect(fault).toHaveCount(0);
});

test('an act says what of it the simulation cannot do, beside what it does to the tank, before it is done, and that it did not add up after', async ({ page }) => {
  await openSetTo(page, { tap: 95 });
  await page.getByRole('button', { name: /more$/ }).click();
  await page.getByRole('button', { name: /^Change water/ }).click();
  await page.getByRole('slider', { name: 'Waterline' }).press('End');
  const band = page.locator('.act-band');
  const notice = band.getByRole('alert').filter({ hasText: 'The simulation cannot do all of this' });
  await expect(notice).toContainText('This warms the water');
  await expect(band.getByRole('alert').filter({ hasText: 'dangerous' })).toBeVisible();
  const change = page.getByRole('button', { name: 'Change the water', exact: true });
  const bottom = async (part: Locator): Promise<number> => part.boundingBox().then((box) => box!.y + box!.height);
  for (const part of [change, notice]) expect(await bottom(part)).toBeLessThan(await bottom(band));
  await change.click();
  await expect(faultOn(page)).toContainText(/Your hands warmed the water .* past 122\s°F/);
});

test('a fault met and gone while the tank ran ahead is told when it gets there, until it is dismissed', async ({ page }) => {
  await openSetTo(page, { tap: 200 });
  await page.getByRole('button', { name: 'Forward 30 days' }).click();
  await expect(page.getByText(dayFrom(ID, 30))).toBeVisible({ timeout: 30_000 });
  const fault = faultOn(page);
  await expect(fault).toContainText(/on day \d+ the keeper warmed the water .* past 122\s°F/);
  await expect(fault).toContainText(/While the tank ran ahead it came in \d+ hours?, and it has not come since/);
  await step(page, 2);
  await expect(fault).toContainText('While the tank ran ahead');
  await fault.getByRole('button', { name: 'See temperature' }).click();
  await expect(page.locator('[data-place="temp"]')).toContainText('While the tank ran ahead');
  await expect(fault).toHaveCount(1);
  await fault.getByRole('button', { name: 'Dismiss' }).click();
  await expect(fault).toHaveCount(0);
  await expect(page.locator('[data-place="temp"]')).not.toContainText('While the tank ran ahead');
});

test('a tank that adds up says nothing of it', async ({ page }) => {
  expect(openPreset(ID).state.standingFaults).toEqual([]);
  await open(page, ID);
  await step(page, 1);
  await expect(faultOn(page)).toHaveCount(0);
});
