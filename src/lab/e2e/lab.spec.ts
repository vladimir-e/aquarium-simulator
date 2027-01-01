import { expect, test, type Page } from '@playwright/test';
import { PRESETS, openPreset } from '../../presets/index.js';
import { SAMPLE_HOUR } from '../../keeper/index.js';
import { DAY } from '../figures.js';
import { LENSES, LENS_IDS } from '../lenses/lenses.js';
import { LIVED_IN, dayFrom, open, stepUntilDark } from './tanks.js';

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
  await open(page, LIVED_IN);
  await page.getByRole('button', { name: 'Step one hour' }).click();
  await expect(page.getByText('3:00 pm')).toBeVisible();
  await expect(page.getByText(dayFrom(LIVED_IN))).toBeVisible();
  await page.getByRole('button', { name: 'Forward 7 days' }).click();
  await expect(page.getByText(dayFrom(LIVED_IN, 7))).toBeVisible();
  await page.getByRole('button', { name: 'One day a second' }).click();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByText(dayFrom(LIVED_IN, 9))).toBeVisible();
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
});

test('each system can be followed on the tank, and stays followed on the next', async ({ page }) => {
  await open(page, 'community');
  for (const id of LENS_IDS) {
    const { name, vessels } = LENSES[id];
    const row = page.getByRole('button', { name, exact: true });
    expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(34);
    await row.click();
    await expect(row).toHaveAttribute('aria-pressed', 'true');
    const shown = page.getByRole('group', { name: `${name}, on the tank` }).locator('[data-vessel]');
    await expect(shown.first()).toBeVisible();
    expect(await shown.count()).toBeLessThanOrEqual(vessels.length);
  }
  await page.getByRole('link', { name: /back to the shelf/ }).click();
  await page.locator(`a[href$="/tank/${LIVED_IN}"]`).click();
  await expect(page.getByRole('button', { name: LENSES.life.name, exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('a tank opens on the lens of what the shelf says of it, until another is picked', async ({ page }) => {
  await page.goto('/');
  const labels = page.locator('.shelf-label .line');
  await expect(labels).toHaveCount(PRESETS.length);
  const finding = page.getByRole('region', { name: 'What stands out' });
  for (const { id } of PRESETS.slice(0, 4)) {
    const link = page.locator(`a[href$="/tank/${id}"]`);
    const says = await link.locator('.line').innerText();
    await link.click();
    await expect(finding.getByRole('heading')).toHaveText(says);
    await page.getByRole('link', { name: /back to the shelf/ }).click();
  }
  await open(page, LIVED_IN);
  for (const id of LENS_IDS) {
    await page.getByRole('button', { name: LENSES[id].name, exact: true }).click();
    await expect(finding).toHaveAttribute('data-lens', id);
  }
});

test('an opened tank has its thirty days on the recorder and says what stands out', async ({ page }) => {
  await open(page, 'community');
  const traces = page.getByRole('img', { name: 'The last thirty days' }).locator('.ink');
  await expect(traces.first()).toBeAttached();
  for (const trace of await traces.all()) expect((await trace.getAttribute('d'))!.split('L').length).toBeGreaterThan(200);
  await expect(page.getByRole('region', { name: 'What stands out' }).getByRole('heading')).toHaveText(/\w/);
});

test('the ways forward take a finger anywhere in 44 px', async ({ page }) => {
  await open(page, LIVED_IN);
  for (const button of await page.getByRole('group', { name: 'Carry on under its keeper' }).getByRole('button').all()) {
    const name = (await button.getAttribute('aria-label'))!;
    const { x, y, width, height } = (await button.boundingBox())!;
    expect(width).toBeGreaterThanOrEqual(43.9);
    const middle = y + height / 2;
    for (const at of [middle - 21.5, middle + 21.5]) {
      const hit = await page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.getAttribute('aria-label'), [x + width / 2, at] as const);
      expect(hit).toBe(name);
    }
  }
});

test('the stage dims when the lamp goes off', async ({ page }) => {
  await open(page, LIVED_IN);
  await stepUntilDark(page, LIVED_IN);
});

const savedHour = (page: Page, id: string): Promise<number | undefined> =>
  page.evaluate(
    (key) =>
      new Promise<number | undefined>((done) => {
        const opening = indexedDB.open('aquarium-lab');
        opening.onsuccess = (): void => {
          const asked = opening.result.transaction('tanks').objectStore('tanks').get(key);
          asked.onsuccess = (): void => {
            opening.result.close();
            done(asked.result?.tank.state.tick);
          };
        };
      }),
    id
  );

test('a tank in progress survives a reload, and can be started over', async ({ page }) => {
  const { tick } = openPreset(LIVED_IN).state;
  await open(page, LIVED_IN);
  await page.getByRole('button', { name: 'Forward 1 day' }).click();
  await expect(page.getByText(dayFrom(LIVED_IN, 1))).toBeVisible();
  await expect.poll(() => savedHour(page, LIVED_IN)).toBe(tick + SAMPLE_HOUR + 24);
  await page.reload();
  await expect(page.getByText(dayFrom(LIVED_IN, 1))).toBeVisible();
  await page.getByRole('link', { name: /back to the shelf/ }).click();
  await page.getByRole('button', { name: 'Start over' }).click();
  await page.getByRole('button', { name: `Put it back to ${dayFrom(LIVED_IN).toLowerCase()}?` }).click();
  await expect(page.getByRole('button', { name: 'Start over' })).toHaveCount(0);
});

test('a tank another version kept says so on the shelf, until it is carried on afresh', async ({ page }) => {
  await open(page, LIVED_IN);
  await page.getByRole('button', { name: 'Forward 1 day' }).click();
  await expect.poll(() => savedHour(page, LIVED_IN)).toBe(openPreset(LIVED_IN).state.tick + SAMPLE_HOUR + DAY);
  await page.evaluate(
    (key) =>
      new Promise<void>((done) => {
        const opening = indexedDB.open('aquarium-lab');
        opening.onsuccess = (): void => {
          const writing = opening.result.transaction('tanks', 'readwrite');
          const kept = writing.objectStore('tanks');
          const asked = kept.get(key);
          asked.onsuccess = (): void => void kept.put({ ...asked.result, engine: -1 }, key);
          writing.oncomplete = (): void => {
            opening.result.close();
            done();
          };
        };
      }),
    LIVED_IN
  );
  await page.goto('/');
  await page.reload();
  const stale = page.getByText('Simulation changed, so it starts fresh');
  await expect(stale).toHaveCount(1);
  await expect(page.locator(`a[href$="/tank/${LIVED_IN}"]`)).toContainText('Simulation changed, so it starts fresh');
  await expect(page.getByRole('button', { name: 'Start over' })).toHaveCount(0);
  await page.locator(`a[href$="/tank/${LIVED_IN}"]`).click();
  await expect(page.getByText(dayFrom(LIVED_IN))).toBeVisible();
  await page.getByRole('button', { name: 'Step one hour' }).click();
  await expect(page.getByText('3:00 pm')).toBeVisible();
  await page.getByRole('link', { name: /back to the shelf/ }).click();
  await expect(page.getByRole('heading', { name: 'Pick a tank' })).toBeVisible();
  await expect(stale).toHaveCount(0);
});

test('says so where the hours cannot be run, and carries on once they can', async ({ page }) => {
  await page.route(/runner\.worker/, (route) => route.abort());
  await open(page, LIVED_IN);
  await page.getByRole('button', { name: 'Step one hour' }).click();
  await expect(page.getByRole('alert')).toContainText('Time stopped here');
  await page.unroute(/runner\.worker/);
  await page.getByRole('button', { name: 'Step one hour' }).click();
  await expect(page.getByText('3:00 pm')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Play' })).toBeEnabled();
});

test('says so where a tank’s record does not load', async ({ page }) => {
  await page.route(new RegExp(`/${LIVED_IN}-[^/]*\\.js$`), (route) => route.abort());
  await page.goto(`/#/tank/${LIVED_IN}`);
  await expect(page.getByRole('alert')).toContainText('did not load');
});

test('a tank that holds still goes dark with its lamp', async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1180, height: 820 } });
  const page = await context.newPage();
  await open(page, LIVED_IN);
  const brightness = (): Promise<number> =>
    page.locator('.camera canvas').evaluate((canvas: HTMLCanvasElement) => {
      const { data } = canvas.getContext('2d')!.getImageData(canvas.width * 0.4, canvas.height * 0.35, canvas.width * 0.25, canvas.height * 0.2);
      return data.reduce((sum, value, i) => (i % 4 === 3 ? sum : sum + value), 0) / data.length;
    });
  const lit = await brightness();
  await stepUntilDark(page, LIVED_IN);
  expect(await brightness()).toBeLessThan(lit * 0.8);
  await context.close();
});

for (const [on, width, height] of [['a phone', 390, 844], ['a phone on its side', 844, 390], ['an iPad', 1180, 820], ['a desk', 1600, 900]] as const) {
  test(`the whole stage fits on ${on}, with nothing to scroll sideways`, async ({ browser }) => {
    const page = await browser.newPage({ viewport: { width, height }, isMobile: width < 1000, hasTouch: true });
    for (const path of ['/', `/#/tank/${LIVED_IN}`, `/#/tank/${LIVED_IN}/o2`]) {
      await page.goto(path);
      const stage = page.locator('.stage');
      await expect(stage.getByRole(path === '/' ? 'heading' : 'button').first()).toBeVisible();
      const box = (await stage.boundingBox())!;
      expect(Math.min(box.x, box.y)).toBeGreaterThanOrEqual(-0.5);
      expect([box.x + box.width <= width + 0.5, box.y + box.height <= height + 0.5]).toEqual([true, true]);
      expect(Math.max(box.width / width, box.height / height)).toBeCloseTo(1, 2);
      expect(await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth])).toEqual([width, width]);
    }
    await page.close();
  });
}
