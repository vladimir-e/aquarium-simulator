import { expect, test, type Page } from '@playwright/test';
import { SAMPLE_HOUR } from '../../keeper/index.js';
import { PRESETS, openPreset } from '../../presets/index.js';
import { LENSES, LENS_IDS } from '../lenses/lenses.js';
import { open, stepUntilDark } from './tanks.js';

/** The most of anything written on the tank that may be under something else. */
const HIDDEN_AT_MOST = 0.1;

/** Everything on the tank that is covered, as the browser lays its type: what, by what, and how much of it. */
const covered = (page: Page): Promise<string[]> =>
  page.evaluate((most) => {
    const boxes = [...document.querySelectorAll('.vessel .glass, .vessel rect.name, .leader rect, .amount rect, .waterline g circle:not(.reach), .finding section')].map((element) => {
      const holder = element.closest<SVGElement>('.vessel, .leader, .amount');
      return { of: holder, says: holder?.textContent ?? element.tagName, box: element.getBoundingClientRect() };
    });
    return boxes.flatMap((one) =>
      boxes.flatMap((other) => {
        if (one === other || (one.of && one.of === other.of)) return [];
        const [a, b] = [one.box, other.box];
        const across = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const down = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        const share = across > 0 && down > 0 ? (across * down) / (a.width * a.height) : 0;
        return share > most ? [`${one.says}, ${Math.round(100 * share)}% under ${other.says}`] : [];
      })
    );
  }, HIDDEN_AT_MOST);

for (const { id, name } of PRESETS) {
  test(`${name} can be read in every lens, by day and by night`, async ({ page }) => {
    const readable = async (when: string): Promise<void> => {
      for (const lens of LENS_IDS) {
        await page.getByRole('button', { name: LENSES[lens].name, exact: true }).click();
        await expect(page.getByRole('group', { name: `${LENSES[lens].name}, on the tank` })).toBeVisible();
        expect([when, lens, await covered(page)]).toEqual([when, lens, []]);
      }
    };
    await open(page, id);
    await page.evaluate(() => document.fonts.ready);
    await readable('day');
    const lead = page.locator('.lead > span > span');
    await expect(lead.first()).not.toHaveText(/^Trying/, { timeout: 30_000 });
    expect(await lead.evaluateAll((lines) => lines.filter((line) => line.scrollWidth > line.clientWidth).map((line) => line.textContent))).toEqual([]);
    const { enabled, schedule } = openPreset(id).state.equipment.light;
    if (!enabled || (schedule.startHour + schedule.duration) % 24 === SAMPLE_HOUR) return;
    await stepUntilDark(page, id);
    await readable('night');
  });
}
