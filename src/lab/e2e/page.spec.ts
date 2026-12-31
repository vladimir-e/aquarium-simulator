import { expect, test, type Locator, type Page } from '@playwright/test';
import { READING_IDS } from '../../readings/index.js';
import { PRESETS, openPreset } from '../../presets/index.js';
import { LENSES, LENS_IDS } from '../lenses/lenses.js';
import { plateShot } from '../plate/shot.js';
import { camera } from '../scene/camera.js';
import { layScene } from '../scene/scene.js';
import { LIVED_IN, open } from './tanks.js';

const TANK = 'community';

const book = (page: Page): Locator => page.getByRole('region', { name: 'Every reading' });
const sectionOf = (page: Page, place: string): Locator => page.locator(`.page [data-place="${place}"]`);

/** Where a section's top stands under the page's own. */
const topOf = async (page: Page, place: string): Promise<number> => (await sectionOf(page, place).boundingBox())!.y - (await book(page).boundingBox())!.y;

async function isAt(page: Page, place: string): Promise<void> {
  await expect(page.locator('main[data-in]')).toHaveCount(1);
  await expect.poll(async () => (await book(page).boundingBox())!.x).toBe(372);
  await expect(page.locator(`.index [data-row="${place}"]`)).toHaveAttribute('aria-current', 'true');
  await expect(page).toHaveURL(new RegExp(`/${place}$`));
  await expect
    .poll(async () => {
      const top = await topOf(page, place);
      return top >= -2 && top < 140 ? 'in sight' : top;
    })
    .toBe('in sight');
}

async function isOut(page: Page): Promise<void> {
  await expect(page.locator('.index')).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Your hands' })).toBeVisible();
}

const wholeTank = async (page: Page): Promise<void> => {
  await page.getByRole('button', { name: 'Whole tank' }).click();
  await isOut(page);
};

test('a vessel, a trace, the finding, a leader and a species each go in at their own place', async ({ page }) => {
  await open(page, TANK);
  await page.getByRole('button', { name: 'Cycle', exact: true }).click();
  await page.getByRole('button', { name: /^Nitrate, / }).click();
  await isAt(page, 'no3');
  await wholeTank(page);

  await page.getByRole('button', { name: /^Go into oxygen/ }).click();
  await isAt(page, 'o2');
  await wholeTank(page);

  await page.getByRole('button', { name: 'Water', exact: true }).click();
  await page.getByRole('region', { name: 'What stands out' }).getByRole('button').click();
  await isAt(page, 'temp');
  await wholeTank(page);

  await page.getByRole('button', { name: /^Filter running/ }).click();
  await isAt(page, 'filter_flow');
  await wholeTank(page);

  await page.getByRole('list', { name: 'What lives here' }).getByRole('button', { name: /angelfish/ }).click();
  await isAt(page, 'angelfish');
  await wholeTank(page);

  await page.getByRole('button', { name: 'Life', exact: true }).click();
  await page.getByRole('button', { name: /^\d+ corydoras, / }).last().click();
  await isAt(page, 'corydoras');
});

test('a tap on a fish or a plant goes in at its species, and one on open water nowhere', async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1180, height: 820 } });
  const page = await context.newPage();
  await open(page, TANK);
  const { state } = openPreset(TANK);
  const scene = layScene(state);
  const at = camera(scene.box, plateShot(state.tank.capacity));
  const spots = scene.animals.map(({ species, x, y, z }) => ({ species, at: at(x, y, z) }));
  const apart = (species: string, [x, y]: readonly [number, number, number]): number => Math.min(...spots.filter((other) => other.species !== species).map(({ at: [ox, oy] }) => Math.hypot(ox - x, oy - y)));
  for (const species of ['angelfish', 'guppy']) {
    const { at: [x, y] } = spots.filter((one) => one.species === species).reduce((a, b) => (apart(species, b.at) > apart(species, a.at) ? b : a));
    await page.mouse.click(x, y);
    await isAt(page, species);
    await wholeTank(page);
  }
  const [swordX, swordY] = at(...(({ x, y, z, height }): [number, number, number] => [x, y + height * 0.1, z])(scene.plants.find(({ species }) => species === 'amazon_sword')!));
  await page.mouse.click(swordX, swordY);
  await expect(page.locator('.index [data-row][aria-current]')).toHaveCount(1);
  await expect(page.locator('.index [data-open] .lens-name')).toHaveAccessibleName('Life');
  await wholeTank(page);
  await page.mouse.click(1100, 480);
  await expect(page.locator('main[data-in]')).toHaveCount(0);
  await context.close();
});

/** Where the rings on the tank are, by the middle of their dye; null with none drawn. */
const ringsAt = (page: Page): Promise<{ x: number; y: number } | null> =>
  page.locator('.camera canvas').evaluate((canvas: HTMLCanvasElement) => {
    const { data, width } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
    let [count, x, y] = [0, 0, 0];
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] !== 11 || data[i + 1] !== 118 || data[i + 2] !== 163) continue;
      count++;
      x += (i / 4) % width;
      y += Math.floor(i / 4 / width);
    }
    return count > 200 ? { x: x / count, y: y / count } : null;
  });

test('while a species is read its own are ringed on the small tank, and the rings go where they swim', async ({ page }) => {
  await page.goto(`/#/tank/${TANK}/neon_tetra`);
  await isAt(page, 'neon_tetra');
  await expect.poll(() => ringsAt(page)).not.toBeNull();
  const before = (await ringsAt(page))!;
  await expect.poll(async () => Math.abs((await ringsAt(page))!.x - before.x), { timeout: 20_000 }).toBeGreaterThan(4);
  await page.locator('.index').getByRole('button', { name: 'Buffer', exact: true }).click();
  await isAt(page, 'ph');
  await expect.poll(() => ringsAt(page)).toBeNull();
});

test('whom a reading reaches leads to them, and what they can stand leads back', async ({ page }) => {
  await page.goto(`/#/tank/${TANK}/no2`);
  await isAt(page, 'no2');
  await sectionOf(page, 'no2').locator('.reaches [data-to="corydoras"]').click();
  await isAt(page, 'corydoras');
  await sectionOf(page, 'corydoras').locator('.stands [data-to="o2"]').click();
  await isAt(page, 'o2');
});

test('inside, a lens’s name jumps to its stretch, a row to its section and a link to what is moved', async ({ page }) => {
  await open(page, TANK);
  await page.getByRole('button', { name: /^Go into nitrite/ }).click();
  for (const id of LENS_IDS) {
    await page.locator('.index').getByRole('button', { name: LENSES[id].name, exact: true }).click();
    await isAt(page, LENSES[id].readings[0]);
    await expect(page.getByRole('heading', { name: LENSES[id].name, level: 1 })).toBeInViewport();
    await expect(page.locator('.corner').getByRole('group')).toHaveAccessibleName(`${LENSES[id].name}, on the tank`);
  }
  await page.locator('.index').getByRole('button', { name: 'Buffer', exact: true }).click();
  await page.locator('.index [data-row="gh"]').click();
  await isAt(page, 'gh');
  await sectionOf(page, 'gh').getByRole('navigation', { name: 'It moves' }).getByRole('button', { name: 'Plant condition' }).click();
  await isAt(page, 'plant_cond');
});

test('the lens follows the page, and the whole tank comes back on it', async ({ page }) => {
  await open(page, TANK);
  await page.getByRole('button', { name: /^Go into nitrite/ }).click();
  await isAt(page, 'no2');
  await book(page).hover();
  const seen = new Set<string>();
  const open_ = page.locator('.index [data-open] .lens-name');
  for (let turn = 0; turn < 60 && !seen.has('Buffer'); turn++) {
    await page.mouse.wheel(0, 500);
    await page.waitForTimeout(60);
    seen.add((await open_.getAttribute('aria-label'))!);
  }
  expect([...seen]).toEqual(['Cycle', 'Breath', 'Buffer']);
  await wholeTank(page);
  await expect(page.locator('.recorder').getByRole('button', { name: 'Buffer', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('group', { name: 'Buffer, on the tank' })).toBeVisible();
});

test('a tap on the small tank brings it back, and so do Escape and the browser', async ({ page }) => {
  await open(page, TANK);
  const goIn = async (): Promise<void> => {
    await page.getByRole('button', { name: /^Go into oxygen/ }).click();
    await isAt(page, 'o2');
  };
  await goIn();
  await page.mouse.click(60, 250);
  await isOut(page);
  await goIn();
  await page.keyboard.press('Escape');
  await isOut(page);
  await goIn();
  await page.goBack();
  await isOut(page);
  await page.goForward();
  await isAt(page, 'o2');
});

test('a reload returns to the place', async ({ page }) => {
  await open(page, TANK);
  await page.getByRole('button', { name: /^Go into nitrite/ }).click();
  await page.locator('.index [data-row="nob"]').click();
  await isAt(page, 'nob');
  await page.locator('.index [data-row="media_nob"]').click();
  await isAt(page, 'media_nob');
  await page.reload();
  await isAt(page, 'media_nob');
  await expect(page.locator('.corner').getByRole('group')).toHaveAccessibleName('Cycle, on the tank');
});

test('an act asked for on the page is done on the large tank, and returns to the page', async ({ page }) => {
  await open(page, TANK);
  await page.getByRole('button', { name: 'Cycle', exact: true }).click();
  await page.getByRole('button', { name: /^Nitrate, / }).click();
  await isAt(page, 'no3');
  const section = sectionOf(page, 'no3');
  const change = section.getByRole('button', { name: /^Change \d+% of the water/ });
  await expect(change).toContainText('In two days', { timeout: 30_000 });
  const stood = await topOf(page, 'no3');

  await change.click();
  await expect(page.locator('main[data-in]')).toHaveCount(0);
  await expect(page.locator('tr[data-followed]')).toContainText('Nitrate');
  await page.getByRole('button', { name: 'Leave it' }).click();
  await isAt(page, 'no3');
  await expect.poll(async () => Math.abs((await topOf(page, 'no3')) - stood)).toBeLessThan(1);

  await change.click();
  const after = await page.getByRole('row', { name: /Nitrate/ }).getByRole('cell').nth(1).innerText();
  await page.getByRole('button', { name: 'Change the water', exact: true }).click();
  await isAt(page, 'no3');
  await expect(section.locator('.value')).toContainText(after);
  await expect(section.locator('.at-once [data-by="hand"]')).toHaveCount(1);
});

for (const { id, name } of PRESETS) {
  test(`every reading has its section on ${name}, and each fits`, async ({ page }) => {
    test.setTimeout(120_000);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(`/#/tank/${id}/no2`);
    await expect(book(page)).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const overflows = (): Promise<string[]> =>
      book(page).evaluate((all) => {
        const { left, right } = all.getBoundingClientRect();
        const inner = [...all.querySelectorAll<HTMLElement>('h1, h2, h3, p, dt, dd, button, svg text, .ledger, .behind')].filter((each) => {
          const box = each.getBoundingClientRect();
          return box.width > 0 && (box.left < left + 27 || box.right > right - 26 || (each.matches('button') && each.scrollHeight > each.clientHeight + 1));
        });
        return [...(all.scrollWidth > all.clientWidth ? [`the page is ${all.scrollWidth} wide`] : []), ...inner.map((each) => `${each.closest<HTMLElement>('[data-place]')?.dataset.place}: ${each.textContent}`)];
      });
    for (const reading of READING_IDS) {
      const section = sectionOf(page, reading);
      await expect(section).toHaveCount(1);
      await section.evaluate((element) => element.scrollIntoView({ block: 'start' }));
      if ((await section.getAttribute('data-absent')) === null) await expect(section.locator('.figure-days')).toBeVisible();
      expect([reading, await overflows()]).toEqual([reading, []]);
    }
    for (const species of await page.locator('.species').evaluateAll((all) => all.map((each) => (each as HTMLElement).dataset.place!))) {
      const section = sectionOf(page, species);
      await section.evaluate((element) => element.scrollIntoView({ block: 'start' }));
      await expect(section.locator('.organism canvas')).toBeVisible();
      expect([species, await overflows()]).toEqual([species, []]);
      const cut = await section.locator('.moved span:not(.label), .holds dt, .limit span').evaluateAll((all) => all.filter((each) => each.scrollWidth > each.clientWidth + 1 && window.getComputedStyle(each).overflow === 'hidden').map(({ textContent }) => textContent));
      expect([species, cut]).toEqual([species, []]);
    }
    expect(errors).toEqual([]);
  });
}

test('only what is near is drawn', async ({ page }) => {
  await page.goto(`/#/tank/${TANK}/no2`);
  await isAt(page, 'no2');
  await expect(sectionOf(page, 'no2').locator('.figure-days')).toBeVisible();
  expect(await page.locator('.figure-days').count()).toBeLessThan(6);
});

test('with motion reduced the page cuts in', async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1180, height: 820 } });
  const page = await context.newPage();
  await open(page, LIVED_IN);
  await page.getByRole('button', { name: /^Go into oxygen/ }).click();
  expect(await page.evaluate(() => document.getAnimations().filter(({ playState }) => playState === 'running').length)).toBe(0);
  await expect(page.locator('.flyer')).toHaveCount(0);
  await isAt(page, 'o2');
  await context.close();
});
