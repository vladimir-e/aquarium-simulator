import { expect, test, type Page } from '@playwright/test';

async function open(page: Page, id: string): Promise<void> {
  await page.goto(`/#/tank/${id}`);
  await expect(page.getByText('2:00 pm')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Feed\b/ })).toBeEnabled();
}

test('an act opens in the band, runs its two days, and is done to the tank', async ({ page }) => {
  await open(page, 'nano-shrimp');
  await page.getByRole('button', { name: /^Feed\b/ }).click();
  await expect(page.getByRole('heading', { name: /^Feed 0\.03 g/ })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Systems' })).toHaveCount(0);
  await page.getByRole('slider', { name: 'Food' }).fill('0.2');
  await expect(page.getByRole('heading', { name: 'Feed 0.20 g' })).toBeVisible();
  const food = page.getByRole('row', { name: /Food in the water/ });
  await expect(food.getByRole('cell').nth(1)).toHaveText('0.20');
  await expect(food.getByRole('cell').nth(2)).toHaveText(/\d/);
  await page.getByRole('button', { name: 'Feed them' }).click();
  await expect(page.getByRole('region', { name: 'Systems' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Feed\b/ })).toContainText('just now');
});

test('leaving an act puts the band back and the tank as it was', async ({ page }) => {
  await open(page, 'nano-shrimp');
  await page.getByRole('button', { name: 'Heater: 75°' }).click();
  await page.getByRole('group', { name: 'Power' }).getByRole('button', { name: 'off' }).click();
  await expect(page.getByRole('heading', { name: 'Switch the heater off' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Heater: 75°' })).toBeVisible();
  await page.getByRole('button', { name: 'Heater: 75°' }).click();
  await page.getByRole('group', { name: 'Power' }).getByRole('button', { name: 'off' }).click();
  await page.getByRole('button', { name: 'Switch it off' }).click();
  await expect(page.getByRole('button', { name: 'Heater: Off' })).toBeVisible();
});

test('a water change is dragged on the waterline', async ({ page }) => {
  await open(page, 'community');
  await page.getByRole('button', { name: 'Change 30% of the water' }).click();
  const line = page.getByRole('slider', { name: 'Waterline' });
  await expect(line).toHaveAttribute('aria-valuenow', '30');
  const handle = (await line.locator('circle').boundingBox())!;
  const [x, y] = [handle.x + handle.width / 2, handle.y + handle.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 50, { steps: 5 });
  await expect(page.getByRole('heading', { name: 'Change 50% of the water' })).toBeVisible();
  await page.mouse.move(x, y - 200, { steps: 5 });
  await expect(page.getByRole('button', { name: 'Change the water', exact: true })).toBeDisabled();
  await page.mouse.move(x, y + 50, { steps: 5 });
  await page.mouse.up();

  const after = await page.getByRole('row', { name: /Nitrate/ }).getByRole('cell').nth(1).innerText();
  await expect(page.getByRole('img', { name: /over the next two days/ }).locator('path')).toHaveCount(3);
  await page.getByRole('button', { name: 'Change the water', exact: true }).click();
  await expect(page.getByRole('button', { name: `nitrate ${after} to` })).toBeVisible();
});

test('a finger drags it too', async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true, viewport: { width: 1180, height: 820 } });
  const page = await context.newPage();
  await open(page, 'nano-shrimp');
  await page.getByRole('button', { name: 'Change 20% of the water' }).tap();
  const line = page.getByRole('slider', { name: 'Waterline' });
  const { x, y, width, height } = (await line.locator('circle').boundingBox())!;
  const cdp = await context.newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', by: number): Promise<unknown> =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: x + width / 2, y: y + height / 2 + by }] });
  await touch('touchStart', 0);
  for (const by of [15, 30, 45, 60]) await touch('touchMove', by);
  await touch('touchEnd', 60);
  expect(Number(await line.getAttribute('aria-valuenow'))).toBeGreaterThan(30);
  await context.close();
});

test('a chore is taken over from the keeper', async ({ page }) => {
  await open(page, 'community');
  await page.getByRole('button', { name: /^Keeper: 8 chores/ }).click();
  await page.getByRole('switch', { name: /^Top off/ }).click();
  await expect(page.getByRole('button', { name: /^Keeper: 7 of 8 chores/ })).toBeVisible();
  await page.getByRole('button', { name: 'Back to the systems' }).click();
  await page.getByRole('button', { name: 'Forward 1 day' }).click();
  await expect(page.getByText('Day 212')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Top off/ })).toContainText('43 h ago');
  await expect(page.getByRole('button', { name: /^Feed\b/ })).toContainText('19 h ago');
});

test('a tank is built from nothing', async ({ page }) => {
  await page.goto('/#/tank/bare');
  await expect(page.getByText('2:00 pm')).toBeVisible();
  const act = async (name: string, confirm: string): Promise<void> => {
    await page.getByRole('button', { name: /more$/ }).click();
    await page.getByRole('button', { name: new RegExp(`^${name}\\b`) }).click();
    await page.getByRole('button', { name: confirm, exact: true }).click();
  };
  await act('Change the size', 'Start the new tank');
  await expect(page.getByText('15 gal')).toBeVisible();
  await expect(page.getByText('2:00 pm')).toBeVisible();
  await page.getByRole('button', { name: /Start the filter/ }).click();
  await page.getByRole('button', { name: 'Start it' }).click();
  await act('Change the bed', 'Lay it');
  await act('Add stone or wood', 'Put it in');
  await act('Plant', 'Plant it');
  await act('Add fish', 'Put them in');
  await expect(page.getByRole('list', { name: 'What lives here' }).getByRole('listitem')).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Filter: On' })).toBeVisible();
});
