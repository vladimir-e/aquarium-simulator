import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from '../../presets/index.js';
import { STAGE } from '../theme/Stage.js';
import { open } from './tanks.js';

/** What of an open act does not fit: a button off its panel or the stage, one part over another, a figure cut or wrapped. */
const misfits = (page: Page): Promise<string[]> =>
  page.locator('.act-band').evaluate((band, stage) => {
    const [panel, buttons] = [band.getBoundingClientRect(), band.querySelector('.act-buttons')!.getBoundingClientRect()];
    const over = [...band.querySelectorAll('.act > p, .act > .controls')].filter((part) => part.getBoundingClientRect().bottom > buttons.top + 1);
    const cut = [...band.querySelectorAll<HTMLElement>('.before-after :is(th button, td)')].filter((cell) => cell.scrollWidth > cell.clientWidth || cell.offsetHeight > 41);
    return [
      ...(buttons.bottom > Math.min(panel.bottom, stage.height) || buttons.right > stage.width ? [`its buttons end at ${buttons.bottom}`] : []),
      ...over.map((part) => `${part.className || 'its words'} run into its buttons`),
      ...cut.map((cell) => `"${cell.innerText}" is cut`),
    ];
  }, STAGE);

for (const { id, name } of PRESETS) {
  test(`every hand fits its band on ${name}`, async ({ page }) => {
    test.setTimeout(180_000);
    await open(page, id);
    const fits = async (): Promise<void> => {
      const band = page.locator('.act-band');
      await expect(band).toBeVisible();
      await expect(band.getByText('Trying it two days ahead…')).toHaveCount(0, { timeout: 30_000 });
      await expect(band).not.toHaveAttribute('data-catching-up', 'true', { timeout: 30_000 });
      expect([await band.getAttribute('aria-label'), await misfits(page)]).toEqual([await band.getAttribute('aria-label'), []]);
    };
    const back = (): Promise<void> => page.keyboard.press('Escape');

    const daily = page.locator('.verbs button:enabled:not(:last-child)');
    for (let i = 0; i < (await daily.count()); i++) {
      await daily.nth(i).click();
      await fits();
      await back();
    }
    const more = page.locator('.more-verbs button');
    await page.getByRole('button', { name: /more$/ }).click();
    const verbs = await more.count();
    await back();
    for (let i = 0; i < verbs; i++) {
      await page.getByRole('button', { name: /more$/ }).click();
      if (await more.nth(i).isEnabled()) {
        await more.nth(i).click();
        await fits();
      }
      await back();
    }
    const devices = page.locator('.all-devices button');
    await page.getByRole('button', { name: 'All devices' }).click();
    const kinds = await devices.count();
    await back();
    for (let i = 0; i < kinds; i++) {
      await page.getByRole('button', { name: 'All devices' }).click();
      await devices.nth(i).click();
      await fits();
      const off = page.getByRole('group', { name: 'Power' }).getByRole('button', { name: 'off' });
      if (await off.count()) {
        await off.click();
        await fits();
      }
      await back();
    }
  });
}
