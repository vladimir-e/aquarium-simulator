import { describe, it, expect } from 'vitest';
import { addOrganics, portion } from '../core/organics.js';
import { livestockDefaults } from '../config/livestock.js';
import { FISH_SPECIES_DATA } from '../livestock/species.js';
import { createSimulation, type Fish } from '../state.js';
import { fishRecord } from '../tests/fish.js';
import { LEAN, ofFood, organicsCloseTo } from '../tests/organics.js';
import { plantRecord } from '../tests/plant.js';
import { gutCapacity } from './digestion.js';
import { fishLength, fishSize } from './fish-body.js';
import {
  clearance,
  clearances,
  coverSurface,
  devour,
  gapeShare,
  huntedRate,
  hunterOf,
  openFish,
  openShare,
  preyVulnerability,
  type Hunter,
} from './predation.js';
import { NO_STRESS } from './reserve.js';

const REFERENCE = { tau: 1, supply: 1, omega: 1, stress: NO_STRESS };

describe('a hunter', () => {
  it('searches by its surface: twice the length, four times the water', () => {
    const fish = fishRecord();
    const twice = { ...fish, budget: { ...fish.budget, structure: 8 * fish.budget.structure } };
    const [one, two] = [fish, twice].map((f) => hunterOf(f, REFERENCE, livestockDefaults));
    expect(two.search / one.search).toBeCloseTo(4, 10);
    expect(two.reach / one.reach).toBeCloseTo(2, 10);
    expect(one.reach).toBeCloseTo(FISH_SPECIES_DATA[fish.species].gape * fishLength(fish), 12);
  });

  it('searches at the pace its appetite runs at, and not at all without oxygen', () => {
    const search = (pace: { supply: number; omega: number }): number => hunterOf(fishRecord(), pace, livestockDefaults).search;
    expect(search({ supply: 2, omega: 0.5 })).toBeCloseTo(search(REFERENCE), 12);
    expect(search({ supply: 1, omega: 0 })).toBe(0);
  });

  it('takes the small nearly whole, the longer the fewer, and none its mouth has no room for', () => {
    const shares = [0.01, 0.2, 0.5, 0.9, 1, 1.5].map((length) => gapeShare(length, 1));
    expect(shares[0]).toBeGreaterThan(0.99);
    for (let i = 1; i < 5; i++) expect(shares[i]).toBeLessThan(shares[i - 1]);
    expect(shares.slice(4)).toEqual([0, 0]);
  });

  it('eats no fish of its own size, so equals never hunt each other', () => {
    for (const species of ['neon_tetra', 'betta', 'guppy', 'angelfish', 'corydoras'] as const) {
      const fish = fishRecord({ species });
      expect(clearance(fishLength(fish), hunterOf(fish, REFERENCE, livestockDefaults))).toBe(0);
    }
  });
});

describe('clearances', () => {
  it('sums every hunter on every prey, as a pairwise sum does', () => {
    const hunters: Hunter[] = [0.3, 1.2, 0.3, 5, 2.2, 0.8].map((reach) => ({ reach, search: 0.1 * reach ** 2 }));
    const prey = [0.8, 0.05, 6, 0.3, 1.1, 0.05, 2];
    clearances(prey, hunters).forEach((cleared, i) =>
      expect(cleared).toBeCloseTo(hunters.reduce((sum, hunter) => sum + clearance(prey[i], hunter), 0), 10)
    );
    expect(clearances(prey, [])).toEqual(prey.map(() => 0));
  });
});

describe('huntedRate', () => {
  it('is the water cleared over the tank’s, of what is in the open and can be caught', () => {
    const one = huntedRate({ catchable: 1, open: 1 }, 2, 100);
    expect(one).toBeCloseTo(0.02, 12);
    expect(huntedRate({ catchable: 0.2, open: 0.5 }, 2, 100)).toBeCloseTo(0.1 * one, 12);
    expect(huntedRate({ catchable: 1, open: 1 }, 2, 200)).toBeCloseTo(one / 2, 12);
    expect(huntedRate({ catchable: 1, open: 1 }, 2, 0)).toBe(0);
  });
});

describe('a fish outgrowing its hunters', () => {
  it('falls smoothly with its size, from whole at none to nothing grown', () => {
    const exposure = [0, 5, 20, 35, 50, 75, 99, 100].map((size) => preyVulnerability(size, livestockDefaults));
    expect(exposure[0]).toBe(1);
    expect(exposure.at(-1)).toBe(0);
    for (let i = 1; i < exposure.length; i++) expect(exposure[i]).toBeLessThan(exposure[i - 1]);
  });
});

describe('cover', () => {
  it('hides a few nearly all and a crowd hardly at all, and none where nothing hides them', () => {
    expect(openShare(5, 5)).toBeCloseTo(0.5, 12);
    expect(openShare(1, 100)).toBeLessThan(0.01);
    expect(openShare(1e4, 100)).toBeGreaterThan(0.99);
    expect(openShare(1, 0)).toBe(1);
    expect(openShare(0, 0)).toBe(0);
  });

  it('hides a brood by the head in a tank’s rock and leaves, the smaller the better, and grown fish hardly at all', () => {
    const shoal = (count: number, size: number): Fish[] =>
      Array.from({ length: count }, (_, i) => fishRecord({ id: `f${i}`, size }));
    const cover = 1000;
    const spots = (size: number): number => livestockDefaults.fryHiding * cover * preyVulnerability(size, livestockDefaults);
    for (const size of [15, 40, 80]) {
      for (const count of [1, 10, 200]) {
        const fish = shoal(count, size);
        const places = spots(fishSize(fish[0]));
        for (const share of openFish(fish, cover, livestockDefaults)) expect(share).toBeCloseTo(openShare(count, places), 10);
        expect(openFish(fish, 0, livestockDefaults)[0]).toBe(1);
      }
    }
    const [young, grown] = openFish([...shoal(1, 15), fishRecord({ id: 'grown', size: 90 })], cover, livestockDefaults);
    expect(young).toBeLessThan(grown);
    expect(grown).toBeGreaterThan(0.99);
  });

  it('counts rock and leaf, and bare glass as none', () => {
    const bare = createSimulation({ tankCapacity: 100 });
    expect(coverSurface(bare)).toBe(0);
    const fern = (id: string): ReturnType<typeof plantRecord> => plantRecord({ id, species: 'java_fern', size: 100 });
    const planted = { ...bare, plants: [fern('one')] };
    expect(coverSurface(planted)).toBeGreaterThan(0);
    expect(coverSurface({ ...planted, plants: [fern('one'), fern('two')] })).toBeCloseTo(2 * coverSurface(planted), 10);
  });
});

describe('devour', () => {
  it('shares the room in a nearly full gut over everything caught, whichever comes first', () => {
    const hunter = fishRecord({ species: 'angelfish', size: 60 });
    const rich = { bodies: ofFood(100), weights: [1] };
    const lean = { bodies: portion(LEAN, 50), weights: [2] };
    const one = devour([hunter], [REFERENCE], [rich, lean]);
    const other = devour([hunter], [REFERENCE], [lean, rich]);
    expect(one.hunters[0].gut).toEqual(organicsCloseTo(other.hunters[0].gut, 12));
    expect(addOrganics(...one.left, one.hunters[0].gut)).toEqual(organicsCloseTo(addOrganics(rich.bodies, lean.bodies, hunter.gut), 9));
    expect(one.hunters[0].gut.grams).toBeCloseTo(gutCapacity(hunter, REFERENCE), 12);
  });
});
