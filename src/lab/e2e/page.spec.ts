import { expect, test, type Locator, type Page } from '@playwright/test';
import { READING_IDS } from '../../readings/index.js';
import { PRESETS, openPreset } from '../../presets/index.js';
import { LENSES, LENS_IDS } from '../lenses/lenses.js';
import { plateShot } from '../plate/shot.js';
import { camera } from '../scene/camera.js';
import { PLANTS } from '../draw/catalogue.js';
import { layScene } from '../scene/scene.js';
import { LIVED_IN, act, open } from './tanks.js';

const TANK = 'community';
/** Who its stretch of Life opens on. */
const FIRST = layScene(openPreset(TANK).state).animals.some(({ species }) => species === 'neon_tetra') ? 'neon_tetra' : 'guppy';

const book = (page: Page): Locator => page.getByRole('region', { name: 'Every reading' });
const sectionOf = (page: Page, place: string): Locator => page.locator(`.page [data-place="${place}"]`);

/** Where a section's top stands under the page's own. */
const topOf = async (page: Page, place: string): Promise<number> => (await sectionOf(page, place).boundingBox())!.y - (await book(page).boundingBox())!.y;

async function isAt(page: Page, place: string, timeout?: number): Promise<void> {
  const settles = timeout === undefined ? expect : expect.configure({ timeout });
  await settles(page.locator('main[data-in]')).toHaveCount(1);
  await settles.poll(async () => (await book(page).boundingBox())!.x).toBe(372);
  await settles(page.locator(`.index [data-row="${place}"]`)).toHaveAttribute('aria-current', 'true');
  await settles(page).toHaveURL(new RegExp(`/${place}$`));
  await settles
    .poll(async () => {
      const top = await topOf(page, place);
      return top >= -2 && top < 160 ? 'in sight' : top;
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
    await isAt(page, id === 'life' ? FIRST : LENSES[id].readings[0]);
    await expect(page.getByRole('heading', { name: LENSES[id].name, level: 1 })).toBeInViewport();
    if (id !== 'life') await expect(page.locator('.corner').getByRole('group')).toHaveAccessibleName(`${LENSES[id].name}, on the tank`);
  }
  await page.locator('.index').getByRole('button', { name: 'Buffer', exact: true }).click();
  await page.locator('.index [data-row="gh"]').click();
  await isAt(page, 'gh');
  await sectionOf(page, 'gh').getByRole('navigation', { name: 'It moves' }).getByRole('button').last().click();
  await expect(page.locator('.page .species[data-large]')).toHaveCount(2);
  await expect(page).toHaveURL(new RegExp(`/(${Object.keys(PLANTS).join('|')})$`));
});

/** A processor so many times slower than this one. */
const slowed = async (page: Page, rate: number): Promise<void> => {
  await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate });
};

/** What a slowed machine has to end a move in, ms. */
const SLOW = 20_000;

/** What a jump was aimed at comes to the page's top edge, and stays there for a second. */
async function endsAt(page: Page, target: Locator): Promise<void> {
  let since: number | null = null;
  await expect
    .poll(
      async () => {
        const off = Math.round(Math.abs((await target.boundingBox())!.y - (await book(page).boundingBox())!.y));
        since = off === 0 ? (since ?? Date.now()) : null;
        if (since === null) return `${off} px off`;
        return Date.now() - since < 1000 ? 'just there' : 'there';
      },
      { timeout: SLOW, intervals: [100] }
    )
    .toBe('there');
}

const stretchOf = (page: Page, lens: string): Locator => page.locator(`.page [data-stretch="${lens}"]`);

test('on a slow machine a lens’s name, a row deep in Life and a link each end at the top of the page', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto(`/#/tank/${TANK}/no2`);
  await isAt(page, 'no2', SLOW);
  await slowed(page, 8);
  const index = page.locator('.index');
  for (const id of ['life', 'cycle', 'water'] as const) {
    await index.getByRole('button', { name: LENSES[id].name, exact: true }).click();
    await endsAt(page, stretchOf(page, id));
    await expect(page.getByRole('heading', { name: LENSES[id].name, level: 1 })).toBeInViewport();
  }
  await index.getByRole('button', { name: 'Life', exact: true }).click();
  await index.locator('[data-row="plant_cond"]').click();
  await endsAt(page, sectionOf(page, 'plant_cond'));
  await isAt(page, 'plant_cond', SLOW);
  await index.getByRole('button', { name: 'Buffer', exact: true }).click();
  await index.locator('[data-row="gh"]').click();
  await endsAt(page, sectionOf(page, 'gh'));
  await sectionOf(page, 'gh').getByRole('navigation', { name: 'It moves' }).getByRole('button').last().click();
  await expect(page).toHaveURL(new RegExp(`/(${Object.keys(PLANTS).join('|')})$`), { timeout: SLOW });
  const plant = page.url().split('/').at(-1)!;
  await endsAt(page, sectionOf(page, plant));
  await isAt(page, plant, SLOW);
});

test('a jump the machine stalls on, for longer than a glide takes, still ends where it was aimed', async ({ page }) => {
  await page.goto(`/#/tank/${TANK}/o2`);
  await isAt(page, 'o2');
  await page.locator('.index').getByRole('button', { name: 'Life', exact: true }).click();
  await endsAt(page, stretchOf(page, 'life'));
  for (const place of ['plant_cond', 'corydoras']) {
    await page.locator(`.index [data-row="${place}"]`).evaluate((row: HTMLElement) => {
      row.click();
      const until = performance.now() + 1500;
      while (performance.now() < until);
    });
    await endsAt(page, sectionOf(page, place));
    await isAt(page, place);
  }
});

test('a lens’s name tapped before the page is laid out opens the page at its head', async ({ page }) => {
  await page.goto(`/#/tank/${TANK}`, { waitUntil: 'commit' });
  const wasLaidOut = await page.evaluate(async () => {
    const found = async (selector: string): Promise<HTMLElement> => {
      for (;;) {
        const element = document.querySelector<HTMLElement>(selector);
        if (element) return element;
        await new Promise(requestAnimationFrame);
      }
    };
    (await found('.recorder .trace')).click();
    const name = await found('.index .lens-name');
    const isLaidOut = document.querySelector('.page') !== null;
    name.click();
    return isLaidOut;
  });
  expect(wasLaidOut).toBe(false);
  await isAt(page, LENSES.cycle.readings[0]!);
  await endsAt(page, stretchOf(page, 'cycle'));
  await expect(page.getByRole('heading', { name: LENSES.cycle.name, level: 1 })).toBeInViewport();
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

const wheeled = async (page: Page, by: number): Promise<void> => {
  const stood = await book(page).evaluate((all) => all.scrollTop);
  await page.mouse.wheel(0, by);
  await expect.poll(() => book(page).evaluate((all) => all.scrollTop)).not.toBe(stood);
};

test('the browser’s back right after a scroll stays out', async ({ page }) => {
  await open(page, TANK);
  await page.getByRole('button', { name: /^Go into nitrite/ }).click();
  await isAt(page, 'no2');
  await book(page).hover();
  await page.mouse.wheel(0, 2500);
  await expect(page.locator('.index [data-row="no2"]')).not.toHaveAttribute('aria-current', 'true');
  await page.goBack();
  await page.waitForTimeout(600);
  await expect(page).toHaveURL(new RegExp(`/tank/${TANK}$`));
  await isOut(page);
});

test('the browser’s forward opens the page on its own lens, whatever was picked meanwhile', async ({ page }) => {
  await open(page, TANK);
  await page.getByRole('button', { name: /^Go into oxygen/ }).click();
  await isAt(page, 'o2');
  await page.goBack();
  await isOut(page);
  await page.locator('.recorder').getByRole('button', { name: 'Cycle', exact: true }).click();
  await expect(page.getByRole('group', { name: 'Cycle, on the tank' })).toBeVisible();
  await page.goForward();
  await isAt(page, 'o2');
  await expect(page.locator('.index [data-open] .lens-name')).toHaveAccessibleName('Breath');
  await expect(page.locator('.corner').getByRole('group')).toHaveAccessibleName('Breath, on the tank');
});

test('the smallest scroll leaves the page at the section it landed on, the shortest and the last among them', async ({ page }) => {
  await page.goto('/#/tank/bare/no2');
  await isAt(page, 'no2');
  const stubs = await page.locator('.page [data-absent]').evaluateAll((all) => (all as HTMLElement[]).sort((a, b) => a.offsetHeight - b.offsetHeight).map((each) => each.dataset.place!));
  const last = await page.locator('.page [data-place]').last().getAttribute('data-place');
  expect(stubs.length).toBeGreaterThan(4);
  for (const place of [stubs[0]!, stubs[1]!, stubs.at(-1)!, last!]) {
    for (const by of [2, -2]) {
      await page.goto(`/#/tank/bare/${place}`);
      const row = page.locator(`.index [data-row="${place}"]`);
      await expect(row).toHaveAttribute('aria-current', 'true');
      await page.waitForTimeout(200);
      await book(page).hover();
      const canMove = await book(page).evaluate((all, step) => (step < 0 ? all.scrollTop > 2 : all.scrollTop + all.clientHeight < all.scrollHeight - 2), by);
      if (!canMove) continue;
      await wheeled(page, by);
      await page.waitForTimeout(400);
      await expect(row).toHaveAttribute('aria-current', 'true');
      await expect(page).toHaveURL(new RegExp(`/${place}$`));
    }
  }
});

test('the keyboard goes in with the reader, and comes back to what opened the page', async ({ page }) => {
  await open(page, TANK);
  const trace = page.getByRole('button', { name: /^Go into nitrite/ });
  await trace.focus();
  await page.keyboard.press('Enter');
  await isAt(page, 'no2');
  await expect(book(page)).toBeFocused();
  await page.keyboard.press('PageDown');
  await expect.poll(() => book(page).evaluate((all) => all.scrollTop)).toBeGreaterThan(300);
  await page.keyboard.press('Escape');
  await isOut(page);
  await expect(trace).toBeFocused();

  await page.goto(`/#/tank/${TANK}/no3`);
  await isAt(page, 'no3');
  const change = sectionOf(page, 'no3').getByRole('button', { name: /^Change \d+% of the water/ });
  await change.focus({ timeout: 30_000 });
  await page.keyboard.press('Enter');
  await expect(page.locator('.act-band')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(change).toBeFocused();
  await expect(change).toBeInViewport();

  await page.keyboard.press('Enter');
  await expect(page.locator('.page > div')).toHaveAttribute('inert');
  await page.keyboard.press('Escape');
  await expect(change).toBeFocused();
  await expect(change).toBeInViewport();
});

interface Flown {
  at: number;
  isFlying: boolean;
  flyer: [x: number, y: number] | null;
  index: [x: number, y: number];
}

test('the names fly into the index and out of it, and land where they stay', async ({ page }) => {
  await open(page, TANK);
  await expect(page.locator('.page')).toHaveCount(1);
  const flown = (by: string): Promise<Flown[]> =>
    page.evaluate(
      (selector) =>
        new Promise<Flown[]>((done) => {
          const seen: Flown[] = [];
          const began = performance.now();
          const words = (element: ReturnType<typeof document.querySelector>): [number, number] | null => {
            if (!element) return null;
            const range = document.createRange();
            range.selectNodeContents(element);
            const { left, top } = range.getBoundingClientRect();
            return [left, top];
          };
          document.querySelector(selector)!.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
          const look = (): void => {
            const at = performance.now() - began;
            seen.push({ at, isFlying: document.querySelector('main')!.dataset.flying !== undefined, flyer: words(document.querySelector('.flyer')), index: words(document.querySelector('.index [data-lens-name="cycle"]'))! });
            if (at < 900) requestAnimationFrame(look);
            else done(seen);
          };
          requestAnimationFrame(look);
        }),
      by
    );
  const apart = ([ax, ay]: [number, number], [bx, by]: [number, number]): number => Math.hypot(ax - bx, ay - by);
  const landing = (await flown('.recorder .trace')).filter(({ flyer }) => flyer !== null).at(-1)!;
  expect(apart(landing.flyer!, landing.index)).toBeLessThan(1);
  await isAt(page, 'no2');
  const leaving = (await flown('.whole-tank')).find(({ flyer }) => flyer !== null)!;
  expect(apart(leaving.flyer!, leaving.index)).toBeLessThan(40);
  await isOut(page);
});

for (const { id, name } of PRESETS) {
  test(`the index of ${name} has all six lenses and every row of the open one in sight`, async ({ page }) => {
    await page.goto(`/#/tank/${id}/no2`);
    const index = page.locator('.index');
    for (const lens of LENS_IDS) {
      await index.getByRole('button', { name: LENSES[lens].name, exact: true }).click();
      await expect(index.locator('[data-open] .lens-name')).toHaveAccessibleName(LENSES[lens].name);
      expect([lens, await index.evaluate((all) => all.scrollHeight - all.clientHeight)]).toEqual([lens, 0]);
      expect([lens, await index.locator('.lens-name').count()]).toEqual([lens, LENS_IDS.length]);
    }
  });
}

test('the open lens’s name stays in the index when its rows are scrolled', async ({ page }) => {
  await page.goto(`/#/tank/${TANK}/no2`);
  await isAt(page, 'no2');
  const index = page.locator('.index');
  await index.getByRole('button', { name: 'Life', exact: true }).click();
  await isAt(page, FIRST);
  await index.locator('[data-row="fish_health"]').click();
  await isAt(page, 'fish_health');
  await index.evaluate((all) => all.scrollTo(0, all.scrollHeight));
  const [name, box] = [(await index.locator('[data-lens-name="life"]').boundingBox())!, (await index.boundingBox())!];
  expect(name.y).toBeGreaterThanOrEqual(box.y);
  expect(name.y).toBeLessThan(box.y + box.height - 40);
});

test('a filter a crowd cannot do without is what to start, first, on the plate and in the sections it helps', async ({ page }) => {
  await open(page, 'overcrowded');
  await page.getByRole('button', { name: /^Filter: / }).click();
  await page.getByRole('group', { name: 'Power' }).getByRole('button', { name: 'off' }).click();
  await page.getByRole('button', { name: 'Switch it off' }).click();
  const lead = page.locator('button.lead');
  await expect(lead).toContainText('Start the filter', { timeout: 30_000 });
  await expect(lead).toContainText('Left off,');
  expect(await page.locator('.hands').evaluate((hands) => hands.scrollHeight <= hands.clientHeight)).toBe(true);
  await page.getByRole('button', { name: 'Breath', exact: true }).click();
  await page.getByRole('button', { name: /^Oxygen, / }).click();
  await isAt(page, 'o2');
  await expect(sectionOf(page, 'o2').locator('.remedies button').filter({ hasText: 'Start the filter' })).toBeVisible({ timeout: 30_000 });
  await page.locator('.index').getByRole('button', { name: 'Water', exact: true }).click();
  await page.locator('.index [data-row="filter_flow"]').click();
  await isAt(page, 'filter_flow');
  await expect(sectionOf(page, 'filter_flow').locator('.stopped')).not.toHaveCount(0);
  await expect(sectionOf(page, 'filter_flow').locator('.remedies button').first()).toContainText('Start the filter', { timeout: 30_000 });
});

test('a species nobody feeds is marked starving on its chip, in the index and on its section', async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, 'overcrowded');
  await page.getByRole('button', { name: /^Keeper/ }).click();
  await page.locator('.chores [role=switch]').filter({ hasText: /Feed/ }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Forward 30 days' }).click();
  await expect(page.getByRole('button', { name: 'Play' })).toBeEnabled({ timeout: 60_000 });
  await expect(page.locator('button.lead')).toContainText('Feed ', { timeout: 30_000 });
  const chips = page.getByRole('list', { name: 'What lives here' }).getByRole('button').filter({ has: page.locator('.stain') });
  await chips.first().click();
  await expect(page.locator('main[data-in]')).toHaveCount(1);
  const place = (await page.locator('.index [aria-current]').getAttribute('data-row'))!;
  await expect(page.locator(`.index [data-row="${place}"] .stain`)).toBeVisible();
  await expect(sectionOf(page, place).locator('.verdict')).toHaveText(/Starving|Hungry/);
  await expect(sectionOf(page, place).locator('.told[data-part="reserve"]')).toHaveAttribute('data-wrong', 'true');
  await expect(sectionOf(page, place).locator('.remedies button').first()).toContainText(/^Feed /, { timeout: 30_000 });
});

test('a tank gone into before its page is laid out has it all the same, and a page nobody is in takes no keys', async ({ page }) => {
  await page.goto(`/#/tank/${TANK}`);
  await page.getByRole('button', { name: /^Go into oxygen/ }).click();
  await isAt(page, 'o2');
  await expect(book(page)).toBeFocused();
  const inside = page.locator('.page > div');
  await expect(inside).not.toHaveAttribute('inert');
  await wholeTank(page);
  await expect(inside).toHaveAttribute('inert');
  await expect(book(page)).toHaveCount(0);
});

test('the address of a species that is not here opens Life, and says so', async ({ page }) => {
  await page.goto(`/#/tank/${TANK}/betta`);
  await isAt(page, FIRST);
  await expect(page.getByRole('heading', { name: 'Life', level: 1 })).toBeInViewport();
  await page.goBack();
  await expect(page).not.toHaveURL(/betta/);
});

test('one put in a moment ago is gone in at, and once it is taken out its address is Life’s', async ({ page }) => {
  await open(page, 'bare');
  await act(page, 'Add fish', 'Put them in');
  await page.getByRole('list', { name: 'What lives here' }).getByRole('button', { name: /neon/ }).click();
  await isAt(page, 'neon_tetra');
  await wholeTank(page);
  await page.goto('/#/');
  await page.getByRole('button', { name: 'Start over' }).click();
  await page.getByRole('button', { name: /^Put it back/ }).click();
  await page.goto('/#/tank/bare/neon_tetra');
  await isAt(page, 'fish_health');
  await expect(sectionOf(page, 'neon_tetra')).toHaveCount(0);
});

test('an act asked for on the page is done on the large tank, and returns to the page', async ({ page }) => {
  await open(page, TANK);
  await page.getByRole('button', { name: 'Cycle', exact: true }).click();
  await page.getByRole('button', { name: /^Nitrate, / }).click();
  await isAt(page, 'no3');
  const section = sectionOf(page, 'no3');
  const change = section.getByRole('button', { name: /^Change \d+% of the water/ });
  await expect(change).toContainText('in two days', { timeout: 30_000 });
  const pressed = change.evaluate(
    (button) =>
      new Promise<number>((done) => {
        const topOnPage = (): number => button.closest('[data-place]')!.getBoundingClientRect().top - button.closest('.page')!.getBoundingClientRect().top;
        button.addEventListener('click', () => done(topOnPage()), { capture: true, once: true });
      })
  );
  await change.click();
  const stood = await pressed;
  const isBack = async (): Promise<void> => {
    await expect(page.locator('main[data-in]')).toHaveCount(1);
    await expect(page).toHaveURL(/\/no3$/);
    await expect.poll(async () => Math.abs((await topOf(page, 'no3')) - stood)).toBeLessThan(1);
  };
  await expect(page.locator('main[data-in]')).toHaveCount(0);
  await expect(page.locator('tr[data-followed]')).toContainText('Nitrate');
  await page.getByRole('button', { name: 'Leave it', exact: true }).click();
  await isBack();

  await change.click();
  const after = await page.getByRole('row', { name: /Nitrate/ }).getByRole('cell').nth(1).innerText();
  await page.getByRole('button', { name: 'Change the water', exact: true }).click();
  await expect(page.locator('main[data-in]')).toHaveCount(1);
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
    const collisions = (section: Locator): Promise<string[]> =>
      section.evaluate((all) => {
        const words = [...all.querySelectorAll('.figure-days text, .specimen text, .told')].map((element) => ({ says: element.textContent, box: element.getBoundingClientRect() })).filter(({ box }) => box.width > 0);
        const [ACROSS, DOWN] = [1, 4];
        return words.flatMap((one, i) =>
          words.slice(i + 1).flatMap((other) => {
            const across = Math.min(one.box.right, other.box.right) - Math.max(one.box.left, other.box.left);
            const down = Math.min(one.box.bottom, other.box.bottom) - Math.max(one.box.top, other.box.top);
            return across > ACROSS && down > DOWN ? [`${one.says} over ${other.says}`] : [];
          })
        );
      });
    for (const reading of READING_IDS) {
      const section = sectionOf(page, reading);
      await expect(section).toHaveCount(1);
      await section.evaluate((element) => element.scrollIntoView({ block: 'start' }));
      if ((await section.getAttribute('data-absent')) === null) await expect(section.locator('.figure-days, .none')).toBeVisible();
      expect([reading, await overflows()]).toEqual([reading, []]);
      expect([reading, await collisions(section)]).toEqual([reading, []]);
      const parts = await section.locator('.figure-days .part').allTextContents();
      const heard = parts.length > 0 ? (await section.getByRole('list', { name: /by cause$/ }).textContent())! : '';
      for (const each of await section.locator('.figure-days .part').all()) {
        const [cause, amount] = await each.locator('text').allTextContents();
        expect([reading, heard.includes(`${cause} ${amount}`)]).toEqual([reading, true]);
      }
    }
    for (const species of await page.locator('.species').evaluateAll((all) => all.map((each) => (each as HTMLElement).dataset.place!))) {
      const section = sectionOf(page, species);
      await section.evaluate((element) => element.scrollIntoView({ block: 'start' }));
      await expect(section.locator('.laid canvas')).toBeVisible();
      expect([species, await overflows()]).toEqual([species, []]);
      expect([species, await collisions(section)]).toEqual([species, []]);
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
