import { expect, test } from '@playwright/test';
import { KEEPER_HOUR, SAMPLE_HOUR } from '../../keeper/index.js';
import { PRESETS, openPreset } from '../../presets/index.js';
import { ago, gallons } from '../figures.js';
import { idle } from '../hands/keeping.js';
import { LIVED_IN, act, dayFrom, open, openStocked } from './tanks.js';

test('an act opens in the band, runs its two days, and is done to the tank', async ({ page }) => {
  await open(page, LIVED_IN);
  await page.getByRole('button', { name: /^Feed\b/ }).click();
  await expect(page.getByRole('heading', { name: /^Feed \d+ mg$/ })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Systems' })).toHaveCount(0);
  await page.getByRole('slider', { name: 'Food' }).fill('0.2');
  await expect(page.getByRole('heading', { name: 'Feed 0.20 g' })).toBeVisible();
  const food = page.getByRole('row', { name: /Food in the water/ });
  await expect(food.getByRole('cell').nth(1)).toHaveText(/^0\.2/);
  await expect(food.getByRole('cell').nth(2)).toHaveText(/\d/);
  await page.getByRole('button', { name: 'Feed them' }).click();
  await expect(page.getByRole('region', { name: 'Systems' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Feed\b/ })).toContainText('just now');
});

test('fish are fed by the ration and the pinch', async ({ page }) => {
  await openStocked(page);
  await page.getByRole('button', { name: /^Feed\b/ }).click();
  await expect(page.getByRole('heading', { name: 'Feed a pinch' })).toBeVisible();
  const food = page.getByRole('slider', { name: 'Food' });
  await expect(food).toHaveAttribute('aria-valuetext', /^a pinch, \d+ mg$/);
  await food.press('ArrowLeft');
  await expect(page.getByRole('heading', { name: 'Feed a ration' })).toBeVisible();
  await page.getByRole('button', { name: 'Feed them' }).click();
  await expect(page.getByRole('button', { name: /^Feed\b/ })).toContainText('just now');
});

test('leaving an act puts the band back and the tank as it was', async ({ page }) => {
  await open(page, LIVED_IN);
  const heater = page.getByRole('button', { name: /^Heater: \d+°$/ });
  await heater.click();
  await page.getByRole('group', { name: 'Power' }).getByRole('button', { name: 'off' }).click();
  await expect(page.getByRole('heading', { name: 'Switch the heater off' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(heater).toBeVisible();
  await heater.click();
  await page.getByRole('group', { name: 'Power' }).getByRole('button', { name: 'off' }).click();
  await page.getByRole('button', { name: 'Switch it off' }).click();
  await expect(page.getByRole('button', { name: 'Heater: Off' })).toBeVisible();
});

test('an act left while its two days run and taken up again still gets them', async ({ page }) => {
  await open(page, 'community');
  for (let i = 0; i < 3; i++) {
    await page.getByRole('button', { name: /^Feed\b/ }).click();
    await expect(page.getByRole('heading', { name: /^Feed / })).toBeVisible();
    if (i < 2) await page.keyboard.press('Escape');
  }
  await expect(page.locator('.act-band').getByText('Trying it two days ahead…')).toHaveCount(0, { timeout: 20_000 });
  await expect(page.getByRole('row', { name: /Food in the water/ }).getByRole('cell').nth(2)).toHaveText(/\d/);
});

test('the water can always be changed, off the tank itself or the panel', async ({ page }) => {
  await open(page, 'bare');
  const line = page.getByRole('slider', { name: 'Waterline' });
  await line.focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('heading', { name: 'Change 5% of the water' })).toBeVisible();
  await page.keyboard.press('End');
  await expect(page.getByRole('heading', { name: 'Change 95% of the water' })).toBeVisible();
  await page.keyboard.press('Home');
  await expect(page.getByRole('button', { name: 'Change the water', exact: true })).toBeDisabled();
  await page.keyboard.press('Escape');
  await act(page, 'Change water', 'Change the water');
  await expect(page.getByRole('heading', { name: 'Your hands' })).toBeVisible();
});

test('another size says what it leaves behind before it is started', async ({ page }) => {
  await openStocked(page);
  await page.getByRole('button', { name: /more$/ }).click();
  await page.getByRole('button', { name: /^Change the size/ }).click();
  await expect(page.getByText(/It cannot be undone\./)).toBeVisible();
  await expect(page.getByText(/The clock goes back to the first day\./)).toBeVisible();
  await expect(page.getByRole('cell').nth(2)).toHaveText(/\d/);
  await expect(page.getByText('leave it', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Start the new tank' })).toBeInViewport();
});

test('says so when the browser does not keep the tank', async ({ page }) => {
  await page.addInitScript(() => {
    window.IDBObjectStore.prototype.put = (): never => {
      throw new Error('full');
    };
  });
  await open(page, LIVED_IN);
  await page.getByRole('button', { name: 'Step one hour' }).click();
  await expect(page.getByRole('status')).toContainText('not saving');
  await expect(page.getByRole('button', { name: 'Play' })).toBeEnabled();
});

test('a water change is dragged on the waterline', async ({ page }) => {
  await openStocked(page);
  const line = page.getByRole('slider', { name: 'Waterline' });
  const share = async (): Promise<number> => Number(await line.getAttribute('aria-valuenow'));
  await expect.poll(share).toBe(0);
  const from = await share();
  const handle = (await line.locator('circle').last().boundingBox())!;
  const [x, y] = [handle.x + handle.width / 2, handle.y + handle.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 50, { steps: 5 });
  await expect.poll(share).toBeGreaterThan(from + 10);
  await expect(page.getByRole('heading', { name: `Change ${await share()}% of the water` })).toBeVisible();
  await page.mouse.move(x, y - 200, { steps: 5 });
  await expect(page.getByRole('button', { name: 'Change the water', exact: true })).toBeDisabled();
  await page.mouse.move(x, y + 50, { steps: 5 });
  await page.mouse.up();

  const after = await page.getByRole('row', { name: /Nitrate/ }).getByRole('cell').nth(1).innerText();
  await expect(page.getByRole('img', { name: /over the next two days/ }).locator('path')).toHaveCount(3);
  await page.getByRole('button', { name: 'Change the water', exact: true }).click();
  await page.getByRole('button', { name: 'Cycle', exact: true }).click();
  await expect(page.getByRole('button', { name: `Nitrate, ${after} ppm` })).toBeVisible();
});

test('a tank with nothing in it leads with fitting a filter, and fits none by itself', async ({ page }) => {
  await open(page, 'bare');
  await page.getByRole('button', { name: /^Fit a filter/ }).click();
  await expect(page.getByRole('heading', { name: 'Fit a filter' })).toBeVisible();
  await page.getByRole('button', { name: 'Fit it', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Filter: On' })).toBeVisible();
});

test('nothing is pushed on a tank with nothing wrong, and what mends one opens on the figure it is for', async ({ page }) => {
  await open(page, 'bare');
  await expect(page.getByRole('button', { name: /^Fit a filter/ })).toBeVisible();
  await act(page, 'Add snails or shrimp', 'Put them in');
  const hands = page.getByRole('region', { name: 'Your hands' });
  await expect(hands.locator('button.lead')).toHaveCount(0);

  await page.getByRole('button', { name: /more$/ }).click();
  await page.getByRole('button', { name: /^Dose ammonia/ }).click();
  await page.getByRole('slider', { name: 'Ammonia' }).fill('5');
  await page.getByRole('button', { name: 'Dose it', exact: true }).click();
  await expect(page.getByRole('region', { name: 'What stands out' })).toContainText('Your hands');
  await expect(hands.locator('button.lead')).toContainText(/^Change \d+% of the water/, { timeout: 20_000 });
  const figure = (await hands.locator('button.lead .figure').innerText()).match(/free ammonia|ammonia|condition/)![0];
  await hands.locator('button.lead').click();
  await expect(page.locator('tr[data-followed]')).toContainText(new RegExp(figure, 'i'));
});

test('a finger drags it too', async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true, viewport: { width: 1180, height: 820 } });
  const page = await context.newPage();
  await openStocked(page);
  await page.getByRole('button', { name: /more$/ }).tap();
  await page.getByRole('button', { name: /^Change water/ }).tap();
  await expect(page.getByRole('heading', { name: /^Change \d+% of the water/ })).toBeVisible();
  const line = page.getByRole('slider', { name: 'Waterline' });
  const from = Number(await line.getAttribute('aria-valuenow'));
  const { x, y, width, height } = (await line.locator('circle').last().boundingBox())!;
  const cdp = await context.newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', by: number): Promise<unknown> =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: x + width / 2, y: y + height / 2 + by }] });
  await touch('touchStart', 0);
  for (const by of [15, 30, 45, 60]) await touch('touchMove', by);
  await touch('touchEnd', 60);
  await expect.poll(async () => Number(await line.getAttribute('aria-valuenow'))).toBeGreaterThan(from + 10);
  await context.close();
});

/** A tank whose keeper feeds it and tops it off every evening. */
const kept = PRESETS.map(({ id }) => ({ id, state: openPreset(id).state, schedule: openPreset(id).keeper.schedule })).find(
  ({ state, schedule }) =>
    state.fish.length > 0 &&
    schedule.every(({ action }) => idle(action, state) === null) &&
    ['feed', 'topOff'].every((chore) => schedule.some((entry) => 'every' in entry && entry.every === 1 && entry.action.type === chore))
);

test('a chore is taken over from the keeper', async ({ page }) => {
  test.skip(!kept, 'no keeper both feeds and tops off every day');
  const { id, schedule } = kept!;
  const sinceEvening = 24 - KEEPER_HOUR + SAMPLE_HOUR;
  await open(page, id);
  await page.getByRole('button', { name: new RegExp(`^Keeper: ${schedule.length} chores`) }).click();
  await page.getByRole('switch', { name: /^Top off/ }).click();
  await expect(page.getByRole('button', { name: `Keeper: ${schedule.length - 1} of ${schedule.length} chores` })).toBeVisible();
  await page.getByRole('button', { name: 'Back to the systems' }).click();
  await page.getByRole('button', { name: 'Forward 1 day' }).click();
  await expect(page.getByText(dayFrom(id, 1))).toBeVisible();
  await expect(page.getByRole('button', { name: /^Feed\b/ })).toContainText(ago(sinceEvening));
  await expect(page.getByRole('button', { name: /^Top off/ })).not.toContainText(ago(sinceEvening));
});

test('a tank is built from nothing', async ({ page }) => {
  await open(page, 'bare');
  await act(page, 'Change the size', 'Start the new tank');
  await expect(page.getByRole('link', { name: /back to the shelf/ })).not.toContainText(gallons(openPreset('bare').state.tank.capacity));
  await expect(page.getByText('2:00 pm')).toBeVisible();
  await page.getByRole('button', { name: /^Fit a filter/ }).click();
  await page.getByRole('button', { name: 'Fit it' }).click();
  await act(page, 'Change the bed', 'Lay it');
  await act(page, 'Add stone or wood', 'Put it in');
  await act(page, 'Plant', 'Plant it');
  await act(page, 'Add fish', 'Put them in');
  await expect(page.getByRole('list', { name: 'What lives here' }).getByRole('listitem')).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Filter: On' })).toBeVisible();
});
