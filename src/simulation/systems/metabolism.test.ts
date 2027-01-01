import { describe, it, expect } from 'vitest';
import { bufferTurnover, burn, excrete, fishPace, liveHour, loadStress, processMetabolism } from './metabolism.js';
import { hourlyDraw } from '../core/kinetics.js';
import { NO_STRESS, oxygenPace, type DebStress } from './reserve.js';
import { appetite, energyYield, gutCapacity, type Pace } from './digestion.js';
import { livestockDefaults as config, TOXINS, ZERO_TOXINS, type ToxinVector } from '../config/livestock.js';
import { fishHardiness, toxinEdges } from '../livestock/tolerance.js';
import { waterStressors } from './animal-health.js';
import { createSimulation, type Fish } from '../state.js';
import { NUTRIENTS, WASTE_NUTRIENTS } from '../config/nutrients.js';
import { DEFAULT_CONFIG, configRange, withTunable } from '../config/index.js';
import { MW_C, MW_CO2, MW_NH3, MW_NO3, MW_O2, O2_PER_RESERVE_BURNED } from '../core/chemistry.js';
import { ELEMENTS, NO_ORGANICS, addOrganics, atRecipe, elements, portion, type Organics } from '../core/organics.js';
import { sum } from '../core/sum.js';
import { FISH_SPECIES_DATA, speciesPace, type FishSpecies } from '../livestock/species.js';
import { FISH_COMPOSITION, fishOrganics, fishParams } from './fish-body.js';
import { fishRecord, holdingEggs } from '../tests/fish.js';
import { LEAN, meal, ofFood, organicsCloseTo } from '../tests/organics.js';

const SATURATED = 8;
const REFERENCE: Pace = { tau: 1, supply: 1, omega: 1, stress: NO_STRESS };
const RICH = meal(2, 'carbon', 1.1);
const POOR = meal(0.4);

describe('oxygenPace', () => {
  it('reads 1 in saturated water and above it, and nothing in none', () => {
    expect(oxygenPace(SATURATED, SATURATED, 1)).toBe(1);
    expect(oxygenPace(12, SATURATED, 1)).toBe(1);
    expect(oxygenPace(0, SATURATED, 1)).toBe(0);
  });

  it('is a Monod on dissolved oxygen against saturated water', () => {
    expect(oxygenPace(1, SATURATED, 1)).toBeCloseTo(0.5 / (SATURATED / (1 + SATURATED)), 12);
    expect(oxygenPace(2, SATURATED, 1)).toBeLessThan(oxygenPace(4, SATURATED, 1));
  });
});

const guppy = fishRecord({ species: 'guppy' });
const loadedWith = (load: Partial<ToxinVector>, fish: Fish = guppy): Fish => ({ ...fish, load: { ...ZERO_TOXINS, ...load } });
const edges = toxinEdges(fishHardiness(guppy), FISH_SPECIES_DATA.guppy.toxinEdges);
const WATER = { temperature: 26, oxygen: SATURATED };

const stressOf = (fish: Pick<Fish, 'species' | 'hardinessOffset' | 'load'>): DebStress =>
  loadStress(fish.load, fishHardiness(fish), config, FISH_SPECIES_DATA[fish.species].toxinEdges);

describe('loadStress', () => {
  it('is no stress at all on a fish carrying nothing', () => {
    expect(stressOf(guppy)).toEqual(NO_STRESS);
  });

  it('holds the ceiling whole up to the fish’s own edge, and lowers it hyperbolically on the e-folds past it', () => {
    expect(stressOf(loadedWith({ nitrite: edges.nitrite })).assimilation).toBe(1);
    expect(stressOf(loadedWith({ nitrite: edges.nitrite * Math.E })).assimilation).toBeCloseTo(
      1 / (1 + config.loadAssimilationSeverity),
      12
    );
  });

  it('falls as the load rises past the edge, and stays in (0, 1]', () => {
    const shares = [1, 2, 10, 1e3, 1e12].map(
      (times) => stressOf(loadedWith({ ammonia: edges.ammonia * times })).assimilation
    );
    shares.slice(1).forEach((share, i) => expect(share).toBeLessThan(shares[i]));
    for (const share of shares) {
      expect(share).toBeGreaterThan(0);
      expect(share).toBeLessThanOrEqual(1);
    }
  });

  it('weighs an e-fold of one toxin as an e-fold of another', () => {
    const one = stressOf(loadedWith({ ammonia: edges.ammonia * Math.E ** 2 }));
    const both = stressOf(loadedWith({ ammonia: edges.ammonia * Math.E, nitrate: edges.nitrate * Math.E }));
    expect(both.assimilation).toBeCloseTo(one.assimilation, 12);
  });

  it('reads the e-folds health charges, past the same edges hardiness moves', () => {
    const { resources } = createSimulation({ tankCapacity: 100 });
    const load = { ammonia: 0.1, nitrite: 3, nitrate: 400, co2: 0 };
    const fishes = [
      loadedWith(load),
      loadedWith(load, fishRecord({ species: 'neon_tetra' })),
      loadedWith(load, fishRecord({ species: 'angelfish', hardinessOffset: 0.1 })),
    ];
    for (const fish of fishes) {
      const charged = waterStressors(FISH_SPECIES_DATA[fish.species], fishHardiness(fish), fish.load, resources, resources.water, config);
      const folds = sum(
        TOXINS.map((t) => charged.find((factor) => factor.key === t)!.amount / config[`${t}StressSeverity`])
      );
      expect(1 / stressOf(fish).assimilation - 1).toBeCloseTo(config.loadAssimilationSeverity * folds, 12);
    }
  });

  it('leaves maintenance, growth cost and egg cost whole', () => {
    const stress = stressOf(loadedWith({ ammonia: 1, nitrite: 20, nitrate: 2000, co2: 0 }));
    expect({ ...stress, assimilation: 1 }).toEqual(NO_STRESS);
  });
});

describe('fishPace', () => {
  it('owes at its species’ Arrhenius pace and takes in on its thermal curve, runs on oxygen alone for ω, and on its load for stress', () => {
    const fish = loadedWith({ nitrite: 4 });
    const pace = fishPace(fish, { temperature: 26, oxygen: 3 }, SATURATED, config);
    expect(pace).toMatchObject(speciesPace('guppy', 26));
    expect(pace.omega).toBe(oxygenPace(3, SATURATED, config.oxygenHalfSaturation));
    expect(pace.stress).toEqual(stressOf(fish));
  });

  it('lowers a loaded fish’s hourly appetite below an unloaded one’s, and a full gut still bites', () => {
    const loaded = loadedWith({ nitrite: edges.nitrite * 4 });
    const cleanPace = fishPace(guppy, WATER, SATURATED, config);
    const loadedPace = fishPace(loaded, WATER, SATURATED, config);
    expect(appetite(loaded, loadedPace)).toBeLessThan(appetite(guppy, cleanPace));

    const gut = ofFood(gutCapacity(guppy, cleanPace));
    const assimilated = (fish: Fish, pace: Pace): number =>
      liveHour({ ...fish, gut }, pace, 0, config).fluxes.assimilated;
    expect(assimilated(loaded, loadedPace)).toBeLessThan(assimilated(guppy, cleanPace));
  });
});

describe('burn', () => {
  it('excretes the body’s nitrogen as NH3 through the gills and its minerals, gram for gram', () => {
    const burnt = burn(2, FISH_COMPOSITION);
    expect(burnt.ammonia).toBeCloseTo((2 * FISH_COMPOSITION.nutrients.nitrate * MW_NH3) / MW_NO3, 9);
    for (const n of WASTE_NUTRIENTS) expect(burnt.minerals[n]).toBeCloseTo(2 * FISH_COMPOSITION.nutrients[n], 12);
  });

  it('breathes in the oxygen its reserve’s formula takes and breathes its carbon out as CO2', () => {
    const burnt = burn(0.5, FISH_COMPOSITION);
    expect(burnt.oxygen).toBeCloseTo(0.5 * 1000 * O2_PER_RESERVE_BURNED, 9);
    expect(burnt.co2 / MW_CO2).toBeCloseTo((0.5 * 1000 * FISH_COMPOSITION.carbon) / MW_C, 12);
  });
});

describe('excrete', () => {
  it('excretes a meal’s excess nitrogen as NH3 and its minerals, and respires its carbon as carbohydrate’s', () => {
    const excess = portion(RICH, 0.01);
    const released = excrete(excess);
    expect(released.ammonia).toBeCloseTo((excess.nutrients.nitrate * MW_NH3) / MW_NO3, 12);
    for (const n of WASTE_NUTRIENTS) expect(released.minerals[n]).toBe(excess.nutrients[n]);
    expect(released.oxygen / MW_O2).toBeCloseTo((1000 * excess.carbon) / MW_C, 12);
    expect(released.co2 / MW_CO2).toBeCloseTo((1000 * excess.carbon) / MW_C, 12);
  });
});

describe('liveHour', () => {
  const fed = fishRecord({ species: 'guppy', gut: ofFood(0.003), age: 100 });
  const preyed = { ...fed, gut: addOrganics(ofFood(0.001), portion(FISH_COMPOSITION, 0.002)) };
  const rich = { ...fed, gut: portion(RICH, 0.003) };
  const poor = { ...fed, gut: portion(POOR, 0.003) };
  const held = (fish: Fish): Organics => addOrganics(fish.gut, portion(FISH_COMPOSITION, fishOrganics(fish)));
  const elementsOf = (pool: Organics): number[] => Object.values(elements(pool));

  it('closes its ledger in grams, carbon and every nutrient: gut and body before are gut and body after, feces, excretion and burn', () => {
    const guts = [fed, preyed, rich, poor, { ...fed, gut: portion(LEAN, 0.003) }, { ...fed, gut: NO_ORGANICS }];
    for (const fish of [...guts, { ...fed, health: 40 }]) {
      const hour = liveHour(fish, REFERENCE, 1e-5, config);
      expect(hour.feces.grams).toBeCloseTo(hour.fluxes.feces, 15);
      expect(hour.excreted.grams).toBeCloseTo(hour.fluxes.excreted, 15);
      expect(addOrganics(held(hour.fish), hour.feces, hour.excreted, portion(FISH_COMPOSITION, hour.burned))).toEqual(
        organicsCloseTo(held(fish), 12)
      );
    }
  });

  it('passes κ_P of what it takes at the meal’s own composition', () => {
    for (const fish of [fed, preyed, rich, poor]) {
      const hour = liveHour(fish, REFERENCE, 0, config);
      const taken = hour.digested.grams - hour.fluxes.returned;
      expect(hour.fluxes.feces).toBeCloseTo(fishParams(fish).kappaP * taken, 15);
      expect(hour.feces).toEqual(organicsCloseTo(portion(hour.digested, hour.fluxes.feces), 15));
    }
  });

  it('builds κ_X of the energy in a meal richer than its body in every element and excretes the excess of each at the meal', () => {
    const hour = liveHour(rich, REFERENCE, 0, config);
    const taken = hour.digested.grams - hour.fluxes.returned;
    expect(hour.fluxes.assimilated).toBeCloseTo(energyYield(rich.gut, fishParams(rich)) * taken, 15);
    for (const amount of elementsOf(hour.excreted)) expect(amount).toBeGreaterThan(0);
  });

  it('builds less of a meal leaner in any one nutrient, all of it kept and the others excreted', () => {
    for (const e of NUTRIENTS) {
      const fish = { ...fed, gut: portion(meal(1.5, e, 0.5), 0.003) };
      const hour = liveHour(fish, REFERENCE, 0, config);
      const whole = liveHour({ ...fish, gut: portion(meal(1.5), 0.003) }, REFERENCE, 0, config);
      expect(hour.fluxes.assimilated).toBeLessThan(whole.fluxes.assimilated);
      ELEMENTS.forEach((other) =>
        other === e
          ? expect(elements(hour.excreted)[other]).toBeCloseTo(0, 12)
          : expect(elements(hour.excreted)[other]).toBeGreaterThan(0)
      );
    }
  });

  it('respires what digesting cost it: the carbon of a meal neither passed nor built', () => {
    const { excreted, digested, fluxes } = liveHour(fed, REFERENCE, 0, config);
    const eaten = portion(digested, digested.grams - fluxes.returned).carbon;
    const { kappaX, kappaP } = fishParams(fed);
    expect(excreted.carbon).toBeCloseTo((1 - kappaX - kappaP) * eaten, 15);
    expect(excrete(excreted).oxygen).toBeGreaterThan(0);
  });

  it('passes and excretes nothing negative, at every species and the ends of every recipe tunable', () => {
    const recipes = [
      'livestock.foodCarbonFraction',
      'livestock.foodNitrogenFraction',
      'nutrients.foodMineralContent.phosphate',
      'nutrients.foodMineralContent.potassium',
      'nutrients.foodMineralContent.iron',
    ];
    for (const path of recipes) {
      const { min, max } = configRange(path)!;
      for (const value of [min, max]) {
        const tuned = withTunable(DEFAULT_CONFIG, path, value);
        for (const species of Object.keys(FISH_SPECIES_DATA) as FishSpecies[]) {
          const fish = fishRecord({ species, gut: atRecipe(gutCapacity(fishRecord({ species }), REFERENCE), tuned) });
          const hour = liveHour(fish, REFERENCE, 0, tuned.livestock);
          expect(hour.feces.grams).toBeGreaterThan(0);
          for (const amount of [...elementsOf(hour.feces), ...elementsOf(hour.excreted)]) {
            expect(amount).toBeGreaterThanOrEqual(-1e-15);
          }
        }
      }
    }
  });

  it('digests at its supply pace and hands the gut back what the budget could not take up', () => {
    const hour = liveHour(fed, REFERENCE, 0, config);
    expect(hour.fish.gut.grams).toBeCloseTo(fed.gut.grams - hour.digested.grams + hour.fluxes.returned, 15);
    expect(liveHour(fed, { ...REFERENCE, supply: 2 }, 0, config).digested.grams).toBeGreaterThan(hour.digested.grams);
  });

  it.each(['male', 'female'] as const)('burns a share of a %s’s brood buffer at its sex’s turnover, paced by τ and ω', (sex) => {
    const holding = holdingEggs({ ...fed, sex }, 50);
    const pace = { ...REFERENCE, tau: 1.5, omega: 0.5 };
    const key = `${sex}BufferTurnover` as const;
    const hour = liveHour(holding, pace, 0, config);
    const kept = liveHour(holding, pace, 0, { ...config, [key]: 0 });
    const turned = kept.fish.budget.broodBuffer * hourlyDraw(config[key] * 0.75);
    expect(turned).toBeGreaterThan(0);
    expect(kept.fish.budget.broodBuffer - hour.fish.budget.broodBuffer).toBeCloseTo(turned, 15);
    expect(hour.burned - kept.burned).toBeCloseTo(turned, 15);
  });

  it('takes a species’ own turnover of roe over the table’s, and for its females alone', () => {
    const roe = FISH_SPECIES_DATA.neon_tetra.breeding.roeTurnover!;
    expect(bufferTurnover({ species: 'neon_tetra', sex: 'female' }, config)).toBe(roe);
    expect(bufferTurnover({ species: 'neon_tetra', sex: 'male' }, config)).toBe(config.maleBufferTurnover);
    expect(bufferTurnover({ species: 'guppy', sex: 'female' }, config)).toBe(config.femaleBufferTurnover);
  });

  it('settles a female’s brood buffer where a constant income meets its turnover, from either side', () => {
    const she = fishRecord({ species: 'guppy', sex: 'female' });
    const { femaleBufferTurnover } = config;
    const income = liveHour(she, REFERENCE, 0, { ...config, femaleBufferTurnover: 0 }).fish.budget.broodBuffer;
    const level = income / femaleBufferTurnover;
    const settled = (start: number): number => {
      let broodBuffer = start;
      for (let hour = 0; hour < 12 / femaleBufferTurnover; hour++) {
        broodBuffer = liveHour({ ...she, budget: { ...she.budget, broodBuffer } }, REFERENCE, 0, config).fish.budget.broodBuffer;
      }
      return broodBuffer;
    };
    expect(income).toBeGreaterThan(0);
    for (const start of [0, 3 * level]) expect(settled(start) / level).toBeCloseTo(1, 3);
  });

  it('ages an hour and keeps exp(−h) of its survival', () => {
    const old = { ...fed, budget: { ...fed.budget, hazard: 1e-3 }, survival: 0.8 };
    const hour = liveHour(old, REFERENCE, 0, config);
    expect(hour.fish.age).toBe(101);
    expect(hour.fish.survival).toBeCloseTo(0.8 * Math.exp(-1e-3), 15);
  });
});

describe('processMetabolism', () => {
  const school = [
    fishRecord({ id: 'a', species: 'guppy', size: 30, gut: ofFood(0.01) }),
    fishRecord({ id: 'b', species: 'guppy', size: 70, gut: ofFood(0.01) }),
  ];

  it('returns nothing for no fish', () => {
    expect(processMetabolism([], [], [], config)).toEqual({ hours: [], feces: NO_ORGANICS, excreted: NO_ORGANICS, burned: 0 });
  });

  it('passes the hours’ feces, excretion and burn', () => {
    const result = processMetabolism(school, [REFERENCE, REFERENCE], [0, 0], config);
    expect(result.feces).toEqual(organicsCloseTo(addOrganics(...result.hours.map((hour) => hour.feces)), 15));
    expect(result.feces.grams).toBeCloseTo(sum(result.hours.map((hour) => hour.fluxes.feces)), 15);
    expect(result.excreted).toEqual(organicsCloseTo(addOrganics(...result.hours.map((hour) => hour.excreted)), 15));
    expect(result.burned).toBe(sum(result.hours.map((hour) => hour.burned)));
    expect(result.feces.grams).toBeGreaterThan(0);
  });
});
