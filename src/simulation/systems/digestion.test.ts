import { describe, it, expect } from 'vitest';
import {
  appetite,
  digest,
  fullPaceLine,
  dayOfFood,
  energyYield,
  filling,
  gutCapacity,
  gutRoom,
  reserveYield,
  swallow,
  upkeepFood,
  type Pace,
} from './digestion.js';
import { livestockDefaults as config } from '../config/livestock.js';
import { hourlyDraw } from '../core/kinetics.js';
import { HOURS_PER_DAY } from '../core/clock.js';
import { assimilationCeiling, maxStructuralLength, stepDeb } from './deb.js';
import { maxReserveDensity, NO_STRESS } from './reserve.js';
import { debParams, FISH_SPECIES_DATA, midRangeTemperature, speciesPace, type FishSpecies } from '../livestock/species.js';
import { DEFAULT_CONFIG, withTunable } from '../config/index.js';
import { NUTRIENTS } from '../config/nutrients.js';
import { FISH_COMPOSITION, fishParams } from './fish-body.js';
import { fishRecord } from '../tests/fish.js';
import { LEAN, meal, ofFood, organicsCloseTo } from '../tests/organics.js';
import { foodRecipe, NO_ORGANICS, portion, scaleOrganics } from '../core/organics.js';
import type { Fish } from '../state.js';

const REFERENCE: Pace = { tau: 1, supply: 1, omega: 1, stress: NO_STRESS };
const guppy = (size: number, gut = 0): Fish => fishRecord({ species: 'guppy', size, gut: portion(FISH_COMPOSITION, gut) });

describe('appetite', () => {
  it('is the assimilation ceiling in food: {p_Am}·L² over κ_X', () => {
    const fish = guppy(50);
    const p = debParams('guppy');
    expect(appetite(fish, REFERENCE)).toBeCloseTo(assimilationCeiling(fish.budget, p, REFERENCE) / p.kappaX, 15);
  });

  it('rises with its surface, so a fry eats more for its weight than its parents', () => {
    const [fry, adult] = [guppy(20), guppy(80)];
    const surfaces = (adult.budget.structure / fry.budget.structure) ** (2 / 3);
    expect(appetite(adult, REFERENCE) / appetite(fry, REFERENCE)).toBeCloseTo(surfaces, 12);
    expect(appetite(fry, REFERENCE) / fry.budget.structure).toBeGreaterThan(appetite(adult, REFERENCE) / adult.budget.structure);
  });

  it('runs at its supply pace times ω and falls with assimilation stress', () => {
    const fish = guppy(50);
    const base = appetite(fish, REFERENCE);
    expect(appetite(fish, { ...REFERENCE, supply: 1.5, omega: 0.5 })).toBeCloseTo(0.75 * base, 15);
    expect(appetite(fish, { ...REFERENCE, stress: { ...NO_STRESS, assimilation: 0.4 } })).toBeCloseTo(0.4 * base, 15);
  });
});

describe('reserveYield', () => {
  const p = debParams('guppy');

  it('builds at κ_X on a meal as rich as the body, so a fish eating fish is never short', () => {
    expect(reserveYield(FISH_COMPOSITION, p)).toBe(p.kappaX);
    expect(reserveYield(portion(FISH_COMPOSITION, 0.003), p)).toBe(p.kappaX);
  });

  it('builds κ_X of a meal’s energy, read off its carbon, where no nutrient runs out', () => {
    for (const richness of [0.5, 0.9, 1.1]) {
      expect(reserveYield(meal(2, 'carbon', richness), p)).toBeCloseTo(p.kappaX * richness, 12);
    }
  });

  it('builds what its scarcest nutrient allows of all but the κ_P passed, whichever, whatever the meal weighs', () => {
    for (const e of NUTRIENTS) {
      const lean = meal(1.5, e, 0.5);
      expect(reserveYield(lean, p)).toBeCloseTo((1 - p.kappaP) * 0.5, 12);
      expect(reserveYield(scaleOrganics(lean, 0.002), p)).toBeCloseTo(
        reserveYield(lean, p),
        12
      );
    }
  });

  it('builds nothing of nothing', () => {
    expect(reserveYield(NO_ORGANICS, p)).toBe(0);
  });

  it.each(Object.keys(FISH_SPECIES_DATA) as FishSpecies[])('builds a %s all its energy allows on the default flake', (species) => {
    const params = debParams(species);
    const flake = foodRecipe(DEFAULT_CONFIG);
    expect(reserveYield(flake, params)).toBe(energyYield(flake, params));
  });
});

describe('the food that pays upkeep', () => {
  const fish = guppy(50);
  const p = debParams('guppy');
  const { owed } = stepDeb(fish.budget, p, { fromGut: 0, reserveYield: 0, ...REFERENCE }).fluxes;
  const flake = foodRecipe(DEFAULT_CONFIG);
  const lean = foodRecipe(withTunable(DEFAULT_CONFIG, 'livestock.foodCarbonFraction', 0.4));

  it('is the food whose assimilation pays the upkeep it owes, gram for gram, on any recipe', () => {
    for (const food of [flake, lean]) {
      const fromGut = upkeepFood(fishParams(fish), owed, food);
      const fed = stepDeb(fish.budget, p, { fromGut, reserveYield: reserveYield(food, p), ...REFERENCE });
      expect(fed.fluxes.assimilated).toBeCloseTo(owed, 15);
      expect(fed.fluxes.returned).toBe(0);
    }
  });

  it('takes more of a leaner recipe, and no amount of one that builds nothing', () => {
    expect(upkeepFood(fishParams(fish), owed, lean)).toBeGreaterThan(upkeepFood(fishParams(fish), owed, flake));
    const unbuildable = foodRecipe(withTunable(DEFAULT_CONFIG, 'nutrients.foodMineralContent.phosphate', 0));
    expect(upkeepFood(fishParams(fish), owed, unbuildable)).toBe(Infinity);
  });
});

describe('a day of food', () => {
  const flake = foodRecipe(DEFAULT_CONFIG);

  it.each(Object.keys(FISH_SPECIES_DATA) as FishSpecies[])('holds a grown %s as it is, and grows a young one', (species) => {
    const p = debParams(species);
    const full = (share: number): Fish => {
      const structure = (share * maxStructuralLength(p)) ** 3;
      const body = fishRecord({ species });
      return { ...body, budget: { ...body.budget, structure, reserve: maxReserveDensity(p) * structure } };
    };
    const after = (fish: Fish): number => {
      const { tau } = speciesPace(species, midRangeTemperature(species));
      const fromGut = dayOfFood(fish, midRangeTemperature(species), flake) / HOURS_PER_DAY;
      const pace = { ...REFERENCE, tau, supply: tau };
      const hour = { fromGut, reserveYield: reserveYield(flake, p), energyYield: energyYield(flake, p), ...pace };
      return stepDeb(fish.budget, p, hour).state.structure / fish.budget.structure;
    };
    expect(after(full(1))).toBeCloseTo(1, 9);
    expect(after(full(0.5))).toBeGreaterThan(1);
  });

  it('is more of a leaner food', () => {
    const lean = foodRecipe(withTunable(DEFAULT_CONFIG, 'livestock.foodCarbonFraction', 0.4));
    expect(dayOfFood(guppy(50), 25, lean)).toBeGreaterThan(dayOfFood(guppy(50), 25, flake));
  });
});

describe('the gut', () => {
  it('holds a day of its appetite, and wants the room left in it', () => {
    const fish = guppy(50);
    expect(gutCapacity(fish, REFERENCE)).toBeCloseTo(HOURS_PER_DAY * appetite(fish, REFERENCE), 15);
    const half = { ...fish, gut: portion(FISH_COMPOSITION, gutCapacity(fish, REFERENCE) / 2) };
    expect(gutRoom(half, REFERENCE)).toBeCloseTo(gutCapacity(fish, REFERENCE) / 2, 15);
    expect(gutRoom({ ...fish, gut: ofFood(2 * gutCapacity(fish, REFERENCE)) }, REFERENCE)).toBe(0);
  });

  it('takes more of a leaner food to fill the same room', () => {
    const room = gutRoom(guppy(50), REFERENCE);
    const [flake, lean] = [ofFood(1), LEAN].map((food) => portion(food, filling(room, food)));
    expect(lean.grams).toBeGreaterThan(flake.grams);
    for (const gut of [flake, lean]) expect(gutRoom({ ...guppy(50), gut }, REFERENCE)).toBeCloseTo(0, 15);
    expect(filling(room, NO_ORGANICS)).toBe(0);
  });

  it('digests first order at τ: the same share of whatever it holds, every part of it', () => {
    expect(digest(ofFood(1), 1, config).grams).toBeCloseTo(hourlyDraw(config.digestionRate), 12);
    expect(digest(ofFood(2), 1.5, config).grams).toBeCloseTo(2 * hourlyDraw(1.5 * config.digestionRate), 12);
    expect(digest(ofFood(1), 0, config)).toEqual(NO_ORGANICS);
    expect(digest(ofFood(1), 1e6, config).grams).toBeLessThanOrEqual(1);
    const mixed = portion(LEAN, 2);
    expect(digest(mixed, 1, config)).toEqual(organicsCloseTo(scaleOrganics(mixed, hourlyDraw(config.digestionRate)), 15));
  });

  it('draws the full-pace line where a gut that full digests what the budget can take up in the hour', () => {
    for (const supply of [1, 1.6]) {
      const fish = guppy(50);
      const pace = { ...REFERENCE, supply };
      const line = fullPaceLine(supply, config) * gutCapacity(fish, pace);
      expect(digest(ofFood(line), supply, config).grams).toBeCloseTo(appetite(fish, pace), 12);
    }
    expect(fullPaceLine(0.5, config)).toBe(1);
    expect(fullPaceLine(0, config)).toBe(1);
  });
});

describe('swallow', () => {
  const school = (): Fish[] => [guppy(30), guppy(60), guppy(50, gutCapacity(guppy(50), REFERENCE))];
  const paces = [REFERENCE, REFERENCE, REFERENCE];

  it('takes each share while the gut has room, leaving the eaters as they were', () => {
    const eaters = Object.freeze(school().map((e) => Object.freeze(e)));
    const shares = [1e-5, 3e-5, 0];
    expect(swallow(eaters, paces, shares)).toEqual({ taken: shares, overflow: 0 });
    expect(eaters.map((e) => e.gut.grams)).toEqual([0, 0, gutCapacity(guppy(50), REFERENCE)]);
  });

  it('takes no more than a gut has room for, the rest overflowing, every gram accounted for', () => {
    const eaters = school();
    const { taken, overflow } = swallow(eaters, paces, [5, 5, 5]);
    eaters.forEach((e, i) => expect(e.gut.grams + taken[i]).toBeLessThanOrEqual(gutCapacity(e, REFERENCE) + 1e-15));
    expect(overflow).toBeGreaterThan(0);
    expect(taken.reduce((sum, g) => sum + g, 0) + overflow).toBeCloseTo(15, 12);
  });
});
