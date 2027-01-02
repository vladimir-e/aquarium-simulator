import { beforeAll, describe, it, expect, vi } from 'vitest';
import { produce } from 'immer';
import { createSimulation } from '../create-simulation.js';
import type { Colony, Fish, FloraState, SimulationState } from '../tank/state.js';
import * as engine from '../hour/tick.js';
import { openHour, type Hour } from '../hour/tick.js';
import { gasHours, gasSaturation, netSource, surfaceExchange } from '../water/gas-exchange.js';
import { CO2_MASS_RATE } from '../equipment/co2-generator.js';
import { loseFlora } from '../flora/flora.js';
import { disturbBed, rescape, swapFilter } from '../actions/refit.js';
import * as actions from '../actions/index.js';
import type { Action, ActionResult, ActionType } from '../actions/index.js';
import { CAUSES, type Cause } from '../tank/causes.js';
import type { Effect, Landed } from '../tank/effects.js';
import { createHardscapeItem } from '../equipment/hardscape.js';
import { ANOXIC_DEATH_RATE, NITRIFIER_THERMAL } from '../microbes/nitrifiers.js';
import { ROOT_TAB } from '../actions/root-tab.js';
import { NUTRIENT_HALF_SATURATION } from '../flora/nutrients.js';
import { mapNutrients, NUTRIENTS, WASTE_NUTRIENTS, type Nutrient, type NutrientVector, type WasteNutrient } from '../base/nutrients.js';
import { BED_NUTRIENT_KEYS, GUILDS, guildPopulation, isOrganicStock, STOCK_KEYS, stockHeld, STOCKS, type StockKey, type StockRecord } from '../tank/resources/index.js';
import { getDkh } from '../base/concentration.js';
import { totalCarbon, getPh } from '../base/carbonate.js';
import { arrheniusFactor } from '../base/kinetics.js';
import {
  CACO3_PER_EQUIVALENT,
  CH2O_TO_C_MASS_RATIO,
  C_TO_CO2_MASS_RATIO,
  CO2_TO_O2_MASS_RATIO,
  MG_PER_G,
  MW_C,
  MW_CACO3,
  MW_N,
  MW_NH3,
  MW_NO2,
  MW_NO3,
  RESERVE_TO_N_MASS_RATIO,
} from '../base/chemistry.js';
import { ALGAE_KINDS, bloomCoverage } from '../flora/algae/index.js';
import { bloomParams, plantParams } from '../flora/params.js';
import { floraNutrients, remains } from '../flora/flora-budget.js';
import { offshootStructure } from '../flora/plants/create-plant.js';
import { sizeOf } from '../flora/plants/canopy.js';
import { FISH_COMPOSITION, fishOrganics, frySize } from '../livestock/fish-body.js';
import { stockedBody } from '../livestock/create-fish.js';
import { spawnsAt } from '../livestock/brood.js';
import { clutchOrganics } from '../livestock/clutch.js';
import {
  addOrganics,
  atRecipe,
  portion,
  scaleOrganics,
  sumOrganics,
  NO_ORGANICS,
  FOOD_MINERAL_CONTENT,
  FOOD_NITROGEN_FRACTION,
  FOOD_RECIPE,
  FOOD_CARBON_FRACTION,
  type Organics,
} from '../base/organics.js';
import { sum } from '../base/sum.js';
import { LEAN, ofFood } from './organics.js';
import { freshSubstrate, BED_LEAK_RATE } from '../equipment/substrate.js';
import { plantRecord } from './plant.js';
import { colonised, stock, times } from './stocking.js';
import { bloomAt, bloomsTissue } from './blooms.js';
import { nonFinitePaths } from '../../leaves.js';
import { totalFishMass } from '../actions/fish-management.js';
import { fishRecord, holdingEggs } from './fish.js';
import { colonyOrganics, headCount, stockColony } from '../livestock/colonies/body.js';
import type { ColonyHour } from '../livestock/colonies/index.js';
import type { ColonySpecies } from '../tank/species.js';
import { airless, underAir } from './air.js';
import { deltaOf } from './effects.js';
import { floraOrganics } from './flora.js';
import type * as GasExchange from '../water/gas-exchange.js';
import type { Conditions } from '../tank/conditions.js';
import type { GasHours } from '../tank/system.js';

vi.mock('../water/gas-exchange.js', async (original) => {
  const actual = await original<typeof GasExchange>();
  return { ...actual, gasHours: (tank: SimulationState, conditions: Conditions): GasHours => underAir(tank, actual.gasHours(tank, conditions)) };
});

/** An hour that took no stock past its bounds. */
function runHour(state: SimulationState): Hour {
  const hour = engine.runHour(state);
  expect(hour.faults).toEqual([]);
  return hour;
}

/** What an act did, none of it past a bound either. */
function sound<A extends Landed>(acted: A): A {
  expect(acted.faults).toEqual([]);
  return acted;
}

const applyAction = (state: SimulationState, action: Action): ActionResult => sound(actions.applyAction(state, action));

const tick = (state: SimulationState): SimulationState => runHour(state).end;

function run(state: SimulationState, hours: number): SimulationState {
  let running = state;
  for (let hour = 0; hour < hours; hour++) running = tick(running);
  return running;
}

/** Water too short of calcium to drop scale, for the ledgers of all that moves KH and carbon beside it. */
const soft = (state: SimulationState): SimulationState =>
  produce(state, (draft) => {
    draft.resources.gh = 5 * draft.resources.water;
  });

/** The organic matter the livestock hold: the fish's budgets and every clutch, laid or carried, at their composition, their guts, and the colonies. */
function livestockOrganics({ fish, clutches, colonies = [] }: Pick<SimulationState, 'fish' | 'clutches'> & Partial<Pick<SimulationState, 'colonies'>>): Organics {
  const bodies = sum(fish.map(fishOrganics)) + sum(clutches.map(clutchOrganics));
  return addOrganics(portion(FISH_COMPOSITION, bodies), ...fish.map((f) => f.gut), ...colonies.map(colonyOrganics));
}

/** All organic matter, whatever it was made of: every stock that moves by organics, and the livestock's. */
const pooled = (state: SimulationState): Organics =>
  addOrganics(livestockOrganics(state), ...STOCK_KEYS.filter(isOrganicStock).map((stock) => stockHeld(state, stock)));

/** mg of a nutrient in every stock whose record says it carries it, whatever the form, nitrogen as nitrate. */
const inStocks = (state: SimulationState, n: Nutrient, stocks: readonly StockKey[] = STOCK_KEYS): number =>
  sum(
    stocks.map((stock) => {
      const { nutrient }: StockRecord = STOCKS[stock];
      return nutrient?.of === n && !isOrganicStock(stock) ? stockHeld(state, stock) / nutrient.per : 0;
    })
  );

/** mg of each nutrient the plants and the blooms hold. */
function floraContent({ plants, algae }: SimulationState): NutrientVector {
  const held = [
    ...plants.map((plant) => floraNutrients(plant.budget, plantParams(plant.species))),
    ...ALGAE_KINDS.map((kind) => floraNutrients(algae[kind].budget, bloomParams(kind))),
  ];
  return mapNutrients((n) => held.reduce((sum, content) => sum + content[n], 0));
}

/** Grams of carbon the plants and the blooms hold, every gram of them carbohydrate. */
function floraCarbon({ plants, algae }: SimulationState): number {
  const budgets = [...plants.map((plant) => plant.budget), ...ALGAE_KINDS.map((kind) => algae[kind].budget)];
  return CH2O_TO_C_MASS_RATIO * sum(budgets.map(floraOrganics));
}

/** Grams of carbon in the organic pools and the flora. */
function carbonInPools(state: SimulationState): number {
  return pooled(state).carbon + floraCarbon(state);
}

const asCarbon = (co2: number): number => co2 / C_TO_CO2_MASS_RATIO / 1000;
const dissolvedCarbon = ({ resources: { co2, kh, water } }: SimulationState): number =>
  asCarbon(totalCarbon(co2, getDkh(kh, water)) * water);
const carbonIn = (state: SimulationState): number => carbonInPools(state) + dissolvedCarbon(state);

/** Soft water under a lid that keeps it in. */
const sealed = (state: SimulationState): SimulationState =>
  produce(soft(state), (draft) => {
    draft.equipment.lid.type = 'sealed';
  });

function sealedHours(start: SimulationState, hours: number): SimulationState {
  let state = start;
  for (let hour = 0; hour < hours; hour++) state = airless(() => tick(state));
  return state;
}

/** Grams of nitrogen carried as `nitrate` mg of nitrate. */
const nitrogenOfNitrate = (nitrate: number): number => (nitrate / MW_NO3) * MW_N / 1000;

/** The forms a nutrient takes loose in the water, read off where each is kept: what a water change says leaves is not asked. */
const FORMS_IN_WATER = STOCK_KEYS.filter((stock) => STOCKS[stock].at === 'water' && !isOrganicStock(stock));

/** Nitrogen in the water column, dissolved, mg as N. */
const dissolvedNitrogen = (state: SimulationState): number => 1000 * nitrogenOfNitrate(inStocks(state, 'nitrate', FORMS_IN_WATER));

/** mg of a nutrient everywhere a tank holds it, nitrogen as nitrate. */
const nutrientInPools = (state: SimulationState, n: Nutrient): number =>
  inStocks(state, n) + pooled(state).nutrients[n] + floraContent(state)[n];

const nitrogenInPools = (state: SimulationState): number => nitrogenOfNitrate(nutrientInPools(state, 'nitrate'));

const mineralsInPools = (state: SimulationState, n: WasteNutrient): number => nutrientInPools(state, n);

function alkalinityNetOfNitrogen({ resources, equipment }: SimulationState): number {
  const { kh, ammonia, nitrite, nitrate } = resources;
  const charge = ammonia / MW_NH3 - nitrite / MW_NO2 - (nitrate + equipment.substrate.nutrients.nitrate) / MW_NO3;
  return kh - charge * CACO3_PER_EQUIVALENT;
}

function tetra(id: string): Fish {
  return fishRecord({ id });
}

function cycledTank(tankCapacity = 150): SimulationState {
  return colonised(createSimulation({ tankCapacity }), 1);
}

describe('nitrogen mass', () => {
  it('is conserved through NH3 → NO2 → NO3', () => {
    const start = produce(cycledTank(), (draft) => {
      draft.resources.ammonia = 50;
    });
    const end = run(start, 1000);

    expect(end.resources.ammonia + end.resources.nitrite).toBeLessThan(1);
    expect(nitrogenInPools(end) / nitrogenInPools(start)).toBeCloseTo(1, 2);
  });

  it('is conserved as a colony dies back in 38 °C water, still oxidising', () => {
    const start = produce(cycledTank(), (draft) => {
      draft.resources.temperature = 38;
      draft.environment.roomTemperature = 38;
      draft.resources.ammonia = 500;
    });
    const end = run(start, 1000);

    for (const guild of GUILDS) {
      expect(guildPopulation(end.resources, guild)).toBeLessThan(guildPopulation(start.resources, guild) / 2);
    }
    expect(end.resources.nitrate).toBeGreaterThan(start.resources.nitrate);
    expect(nitrogenInPools(end) / nitrogenInPools(start)).toBeCloseTo(1, 10);
  });

  it('is conserved as the media’s colony dies in a stopped filter and grows back, cells carrying none', () => {
    const start = produce(cycledTank(), (draft) => {
      draft.resources.ammonia = 500;
      draft.equipment.filter.enabled = false;
    });
    const hours = 48;
    const stopped = run(start, hours);
    const end = run(produce(stopped, (draft) => void (draft.equipment.filter.enabled = true)), 200);

    const pace = ANOXIC_DEATH_RATE * arrheniusFactor(start.resources.temperature, NITRIFIER_THERMAL.arrheniusTemp);
    expect(stopped.resources.mediaComammox / start.resources.mediaComammox).toBeCloseTo(Math.exp(-pace * hours), 2);
    expect(stopped.resources.surfaceComammox).toBeGreaterThan(start.resources.surfaceComammox / 2);
    expect(nitrogenInPools(end) / nitrogenInPools(start)).toBeCloseTo(1, 10);
  });

  it('is conserved past an ammonia dose, a tap-water clean and a media swap', () => {
    const start = applyAction(cycledTank(), { type: 'doseAmmonia', ppm: 8 }).state;
    const cleaned = applyAction(run(start, 5), { type: 'filterClean', water: 'tap' }).state;
    const end = run(applyAction(run(cleaned, 5), { type: 'mediaSwap', share: 0.5 }).state, 100);

    expect(end.resources.nitrate).toBeGreaterThan(start.resources.nitrate);
    expect(nitrogenInPools(end) / nitrogenInPools(start)).toBeCloseTo(1, 10);
  });

  it('is conserved through waste rot and the chain', () => {
    const start = produce(cycledTank(), (draft) => {
      draft.resources.waste = atRecipe(10);
    });
    const end = run(start, 2000);

    expect(end.resources.waste.grams).toBeLessThan(0.05);
    expect(nitrogenInPools(end) / nitrogenInPools(start)).toBeCloseTo(1, 2);
  });

  it('is conserved as uneaten food rots', () => {
    const start = produce(cycledTank(), (draft) => {
      draft.resources.food = ofFood(5);
    });
    const end = run(start, 2000);

    expect(end.resources.food.grams).toBeLessThan(0.05);
    expect(nitrogenInPools(end) / nitrogenInPools(start)).toBeCloseTo(1, 10);
  });

  it('is conserved through the bed, as waste settles in and rots there', () => {
    const start = produce(cycledTank(), (draft) => {
      draft.equipment.substrate.type = 'gravel';
      draft.resources.waste = atRecipe(10);
    });
    const mid = run(start, 24);
    const end = run(mid, 2000);

    expect(mid.equipment.substrate.organicReserve.grams).toBeGreaterThan(0);
    expect(nitrogenInPools(mid) / nitrogenInPools(start)).toBeCloseTo(1, 2);
    expect(nitrogenInPools(end) / nitrogenInPools(start)).toBeCloseTo(1, 2);
  });

  it('is conserved through the bed and the chain for waste of a composition far from food’s, most of it ending as dissolved nitrate in the dark', () => {
    const start = produce(cycledTank(), (draft) => {
      draft.equipment.substrate.type = 'gravel';
      draft.equipment.light.enabled = false;
      draft.resources.waste = portion(LEAN, 10);
    });
    const mid = run(start, 24);
    const end = run(mid, 2000);

    expect(mid.equipment.substrate.organicReserve.grams).toBeGreaterThan(0);
    expect(end.resources.nitrate / (end.resources.nitrate + pooled(end).nutrients.nitrate)).toBeGreaterThan(0.5);
    for (const state of [mid, end]) {
      expect(nitrogenInPools(state) / nitrogenInPools(start)).toBeCloseTo(1, 10);
      for (const n of WASTE_NUTRIENTS) expect(mineralsInPools(state, n) / mineralsInPools(start, n)).toBeCloseTo(1, 10);
    }
  });

  it('is conserved with every mineral and all the carbon as a school’s dead rot, are picked at and are taken out', () => {
    const start = sealed(
      produce(cycledTank(), (draft) => {
        draft.fish = [tetra('a'), tetra('b'), fishRecord({ id: 'c', species: 'angelfish', survivalDraw: 1 })];
        draft.colonies = [stockColony('cherry_shrimp', 20)];
      })
    );
    const died = sealedHours(start, 1);
    const picked = sealedHours(died, 6);
    const alone = sealedHours(produce(died, (draft) => void Object.assign(draft, { fish: [], colonies: [] })), 6);
    const later = sealedHours(picked, 24 * 30);

    expect(died.resources.carrion.grams).toBeGreaterThan(0.9 * fishOrganics(start.fish[2]));
    expect(picked.resources.carrion.grams).toBeLessThan(alone.resources.carrion.grams);
    for (const state of [died, picked, later]) {
      expect(carbonIn(state) / carbonIn(start)).toBeCloseTo(1, 10);
      expect(nitrogenInPools(state) / nitrogenInPools(start)).toBeCloseTo(1, 10);
      for (const n of WASTE_NUTRIENTS) expect(mineralsInPools(state, n) / mineralsInPools(start, n)).toBeCloseTo(1, 10);
    }
    const out = applyAction(picked, { type: 'removeBodies' }).state;
    expect(pooled(picked).carbon - pooled(out).carbon).toBeCloseTo(picked.resources.carrion.carbon, 12);
  });

  it('is conserved with every mineral through a filter that traps, stops, turns septic and runs again, and leaves with the debris a rinse washes out', () => {
    const start = produce(cycledTank(), (draft) => {
      draft.equipment.filter.type = 'canister';
      draft.resources.waste = portion(LEAN, 20);
      draft.resources.food = ofFood(5);
    });
    const clogged = run(start, 48);
    const off = run(produce(clogged, (draft) => void (draft.equipment.filter.enabled = false)), 96);
    const on = run(produce(off, (draft) => void (draft.equipment.filter.enabled = true)), 48);

    expect(clogged.equipment.filter.debris.grams).toBeGreaterThan(1);
    expect(off.equipment.filter.septic.grams).toBeGreaterThan(0.01);
    expect(on.equipment.filter.septic.grams).toBeLessThan(1e-6);
    for (const state of [clogged, off, on]) {
      expect(nitrogenInPools(state) / nitrogenInPools(start)).toBeCloseTo(1, 10);
      for (const n of WASTE_NUTRIENTS) expect(mineralsInPools(state, n) / mineralsInPools(start, n)).toBeCloseTo(1, 10);
    }
    const rinsed = applyAction(off, { type: 'filterClean', water: 'tank' }).state;
    const { debris, septic } = off.equipment.filter;
    const kept = rinsed.equipment.filter.debris;
    expect(pooled(off).grams - pooled(rinsed).grams).toBeCloseTo(debris.grams - kept.grams + septic.grams, 12);
  });

  it('is conserved through the fish that eat and digest the food', () => {
    const start = produce(cycledTank(), (draft) => {
      draft.fish = [tetra('a'), tetra('b'), tetra('c')];
      draft.resources.food = ofFood(0.5);
    });
    const fed = run(start, 1);
    const end = run(fed, 48);

    expect(fed.fish.every((f) => f.gut.grams > 0)).toBe(true);
    expect(end.fish).toHaveLength(3);
    expect(nitrogenInPools(fed) / nitrogenInPools(start)).toBeCloseTo(1, 10);
    expect(nitrogenInPools(end) / nitrogenInPools(start)).toBeCloseTo(1, 10);
  });

  it('is conserved through a clutch the fish eat and the water kills', () => {
    const start = produce(cycledTank(), (draft) => {
      draft.fish = [tetra('a'), tetra('b'), tetra('c')];
      draft.clutches = [{ id: 'c', species: 'corydoras', eggs: 30, development: 0 }];
      draft.resources.nitrite = 5 * draft.resources.water;
    });
    const end = run(start, 48);

    expect(end.clutches).toHaveLength(1);
    expect(end.clutches[0].eggs).toBeLessThan(30);
    expect(end.clutches[0].eggs).toBeGreaterThan(0);
    expect(end.fish).toHaveLength(3);
    expect(nitrogenInPools(end) / nitrogenInPools(start)).toBeCloseTo(1, 10);
    for (const n of WASTE_NUTRIENTS) expect(mineralsInPools(end, n) / mineralsInPools(start, n)).toBeCloseTo(1, 10);
  });

  it('is conserved through a clutch the fish eat in the hour it hatches, the hatchlings’ yolks out of their eggs', () => {
    const start = produce(cycledTank(), (draft) => {
      draft.fish = [tetra('a'), tetra('b'), tetra('c')];
      draft.clutches = [{ id: 'c', species: 'corydoras', eggs: 300, development: 0.9999 }];
    });
    const end = run(start, 1);
    const hatchlings = end.fish.filter((f) => !start.fish.some((s) => s.id === f.id));

    expect(end.clutches).toHaveLength(0);
    expect(hatchlings.length).toBeGreaterThan(0);
    expect(hatchlings.length).toBeLessThan(300);
    expect(nitrogenInPools(end) / nitrogenInPools(start)).toBeCloseTo(1, 10);
  });

  it('is conserved with every mineral as snails boom on food left lying and film, then starve in the dark, against the food alone', () => {
    const n = FOOD_NITROGEN_FRACTION;
    const minerals = FOOD_MINERAL_CONTENT;
    const start = produce(cycledTank(), (draft) => {
      draft.equipment.substrate.type = 'gravel';
      draft.colonies = [stockColony('pest_snail', 60), stockColony('nerite', 4)];
      draft.algae.film = bloomAt(draft, 'film', 20);
    });
    let state = start;
    let fed = 0;
    let most = 0;
    const heads = ({ colonies }: SimulationState): number => sum(colonies.map(headCount));
    for (let day = 0; day < 120; day++) {
      const meal = day < 20 ? 0.3 : 0;
      fed += meal;
      state = run(
        produce(state, (draft) => {
          draft.resources.food = addOrganics(draft.resources.food, ofFood(meal));
          draft.equipment.light.enabled = meal > 0;
        }),
        24
      );
      most = Math.max(most, heads(state));
    }

    expect(most).toBeGreaterThan(heads(start));
    expect(heads(state)).toBeLessThan(most / 2);
    expect((nitrogenInPools(state) - fed * n) / nitrogenInPools(start)).toBeCloseTo(1, 10);
    for (const m of WASTE_NUTRIENTS) {
      expect((mineralsInPools(state, m) - fed * minerals[m]) / mineralsInPools(start, m)).toBeCloseTo(1, 10);
    }
  });

  it('is conserved with every mineral as fish hunt shrimp and snails that breed and age beside them, against the food alone', () => {
    const n = FOOD_NITROGEN_FRACTION;
    const minerals = FOOD_MINERAL_CONTENT;
    const start = produce(cycledTank(), (draft) => {
      draft.fish = [tetra('a'), tetra('b'), fishRecord({ id: 'angel', species: 'angelfish', size: 60 })];
      draft.colonies = [stockColony('cherry_shrimp', 400), stockColony('pest_snail', 40), stockColony('amano_shrimp', 5)];
    });
    let state = start;
    let caught = 0;
    for (let hour = 0; hour < 20 * 24; hour++) {
      const fed = hour % 24 === 0 ? ofFood(0.2) : ofFood(0);
      const { end, livestock } = runHour(produce(state, (draft) => void (draft.resources.food = addOrganics(draft.resources.food, fed))));
      caught += sum(livestock.colonies.map(({ taken }) => taken.grams));
      state = end;
    }

    expect(caught).toBeGreaterThan(0);
    expect(state.colonies).toHaveLength(3);
    expect((nitrogenInPools(state) - 20 * 0.2 * n) / nitrogenInPools(start)).toBeCloseTo(1, 10);
    for (const m of WASTE_NUTRIENTS) {
      expect((mineralsInPools(state, m) - 20 * 0.2 * minerals[m]) / mineralsInPools(start, m)).toBeCloseTo(1, 10);
    }
  });

  it('is conserved over a month of guppies breeding, hunting their fry, growing and wearing, against the food alone', () => {
    const n = FOOD_NITROGEN_FRACTION;
    const minerals = FOOD_MINERAL_CONTENT;
    const guppy = (id: string, sex: Fish['sex'], size: number): Fish => fishRecord({ id, species: 'guppy', size, sex });
    let state = produce(cycledTank(10), (draft) => {
      draft.clutches = [{ id: 'brood', species: 'guppy', eggs: 10, development: 0.8, motherId: 'mother' }];
      draft.fish = [
        holdingEggs(guppy('mother', 'female', 90), 40),
        holdingEggs(guppy('father', 'male', 90), 40),
        ...[1, 2, 3, 4, 5].map((i) => guppy(`fry${i}`, i % 2 ? 'male' : 'female', frySize('guppy'))),
      ];
    });
    const start = state;
    let fed = 0;
    let eaten = 0;
    let born = 0;
    let laid = 0;
    for (let hour = 0; hour < 30 * 24; hour++) {
      if (hour % 24 === 0) {
        state = produce(state, (draft) => {
          draft.resources.food = addOrganics(draft.resources.food, ofFood(0.02));
        });
        fed += 0.02;
      }
      const before = state;
      const { end, logs } = runHour(before);
      state = end;
      eaten += logs.filter((log) => log.event === 'fish-died' && log.diedOf === 'eaten').length;
      born += logs.filter((log) => log.event === 'fry-born').length;
      laid += logs.filter((log) => log.event === 'eggs-laid').length;
    }

    expect(born).toBeGreaterThan(0);
    expect(laid).toBeGreaterThan(0);
    expect(eaten).toBeGreaterThan(0);
    expect((nitrogenInPools(state) - fed * n) / nitrogenInPools(start)).toBeCloseTo(1, 10);
    for (const m of WASTE_NUTRIENTS) {
      expect((mineralsInPools(state, m) - fed * minerals[m]) / mineralsInPools(start, m)).toBeCloseTo(1, 10);
    }
  });
});

describe('a pair breeding through a full cycle', () => {
  const HOURS = 14 * 24;
  const start = produce(cycledTank(), (draft) => {
    const bout = spawnsAt('betta');
    draft.fish = [
      holdingEggs(fishRecord({ id: 'she', species: 'betta', sex: 'female' }), bout + 0.5),
      holdingEggs(fishRecord({ id: 'he', species: 'betta' }), bout),
    ];
  });

  it('spends the brood buffers on hatchlings, their embryos’ burn, the eggs lost and the milt, to the gram of carbon', () => {
    let state = start;
    let breathed = 0;
    let left = 0;
    let hatched = 0;
    for (let hour = 0; hour < HOURS && hatched === 0; hour++) {
      const { opened, transfers, end } = runHour(state);
      for (const effect of transfers) {
        if (effect.resource === 'waste' && ['fish-metabolism', 'dead-eggs', 'fish-milt'].includes(effect.cause)) left += effect.delta.carbon;
        if (effect.resource === 'co2' && ['fish-respiration', 'fish-broods', 'fish-digestion'].includes(effect.cause)) {
          breathed += (effect.delta * opened.resources.water) / (C_TO_CO2_MASS_RATIO * MG_PER_G);
        }
      }
      hatched = end.fish.length - 2;
      state = end;
    }
    expect(hatched).toBeGreaterThan(0);
    expect(state.fish.slice(2).every((fry) => fishOrganics(fry) > 0)).toBe(true);
    expect(breathed).toBeGreaterThan(0);
    expect(livestockOrganics(start).carbon).toBeCloseTo(livestockOrganics(state).carbon + breathed + left, 12);
    expect(nitrogenInPools(state) / nitrogenInPools(start)).toBeCloseTo(1, 10);
  });
});

describe('a lone female fasting to her death', () => {
  let start: SimulationState;
  let fasted: SimulationState;
  let end: SimulationState;
  beforeAll(() => {
    const she = fishRecord({ id: 'she', sex: 'female', survivalDraw: 0 });
    start = produce(cycledTank(), (draft) => {
      draft.resources.kh /= 2;
      draft.fish = [holdingEggs(she, 2)];
    });
    fasted = start;
    for (let hour = 0; hour < 30 * 24; hour++) fasted = tick(fasted);
    end = tick(
      produce(fasted, (draft) => {
        draft.fish[0].survivalDraw = draft.fish[0].survival;
      })
    );
  });

  it('burns the eggs she holds and then her body for her upkeep, and dies of old age', () => {
    expect(fasted.fish[0].budget.broodBuffer).toBe(0);
    expect(start.clutches).toHaveLength(0);
    expect(fasted.clutches).toHaveLength(0);
    expect(fasted.fish).toHaveLength(1);
    expect(fasted.fish[0].budget.structure).toBeLessThan(start.fish[0].budget.structure);
    expect(end.fish).toHaveLength(0);
    expect(end.logs.flatMap((log) => (log.event === 'fish-died' ? [log.diedOf] : []))).toEqual(['age']);
  });

  it('conserves nitrogen and every mineral through all of it', () => {
    for (const state of [fasted, end]) {
      expect(nitrogenInPools(state) / nitrogenInPools(start)).toBeCloseTo(1, 10);
      for (const n of WASTE_NUTRIENTS) expect(mineralsInPools(state, n) / mineralsInPools(start, n)).toBeCloseTo(1, 10);
    }
  });
});

describe('the fish as ledger entries', () => {
  const nitrogenOf = (state: Pick<SimulationState, 'fish' | 'clutches'>): number =>
    nitrogenOfNitrate(livestockOrganics(state).nutrients.nitrate);
  const tank = produce(cycledTank(), (draft) => {
    draft.fish = [
      holdingEggs(fishRecord({ id: 'mother', species: 'guppy', sex: 'female', gut: ofFood(0.01) }), 2.4),
      fishRecord({ id: 'fry', species: 'guppy', size: 20, gut: ofFood(0.001) }),
      tetra('adult'),
    ];
    draft.clutches = [
      { id: 'carried', species: 'guppy', eggs: 12, development: 0.3, motherId: 'mother' },
      { id: 'laid', species: 'neon_tetra', eggs: 40, development: 0.3 },
    ];
  });

  it('bring a stocked fish’s body in as an input, exactly', () => {
    const stocked = applyAction(tank, { type: 'addFish', species: 'angelfish', size: 40 }).state;
    const arrived = stocked.fish.at(-1)!;
    expect(stocked.fish).toHaveLength(tank.fish.length + 1);
    expect(nitrogenInPools(stocked) - nitrogenInPools(tank)).toBeCloseTo(nitrogenOf({ fish: [arrived], clutches: [] }), 15);
    const body = stockedBody('angelfish', 40);
    expect(nitrogenOf({ fish: [arrived], clutches: [] })).toBeCloseTo(
      fishOrganics({ species: 'angelfish', budget: body.budget }) * RESERVE_TO_N_MASS_RATIO,
      15
    );
  });

  it('take a removed fish’s body, brood buffer, gut and carried brood out as an output, exactly', () => {
    const removed = applyAction(tank, { type: 'removeFish', fishId: 'mother' }).state;
    const out = { fish: [tank.fish[0]], clutches: [tank.clutches[0]] };
    expect(removed.clutches.map((clutch) => clutch.id)).toEqual(['laid']);
    expect(nitrogenInPools(tank) - nitrogenInPools(removed)).toBeCloseTo(nitrogenOf(out), 15);
  });

  it('take sold fry out as an output, exactly their bodies and guts', () => {
    const sold = applyAction(tank, { type: 'sellFry' }).state;
    expect(sold.fish.map((f) => f.id)).toEqual(['mother', 'adult']);
    expect(nitrogenInPools(tank) - nitrogenInPools(sold)).toBeCloseTo(nitrogenOf({ fish: [tank.fish[1]], clutches: [] }), 15);
  });
});

describe('mineral mass', () => {
  function expectConserved(start: SimulationState, end: SimulationState): void {
    for (const n of WASTE_NUTRIENTS) {
      expect(mineralsInPools(end, n) / mineralsInPools(start, n)).toBeCloseTo(1, 6);
    }
  }

  it('is conserved as uneaten food rots', () => {
    const start = produce(cycledTank(), (draft) => {
      draft.resources.food = ofFood(5);
    });
    const end = run(start, 2000);

    expect(end.resources.food.grams).toBeLessThan(0.05);
    expectConserved(start, end);
  });

  it('is conserved through the bed, as waste settles in and rots there', () => {
    const start = produce(cycledTank(), (draft) => {
      draft.equipment.substrate.type = 'gravel';
      draft.resources.waste = atRecipe(10);
    });
    const mid = run(start, 24);
    const end = run(mid, 2000);

    expect(mid.equipment.substrate.organicReserve.grams).toBeGreaterThan(0);
    expectConserved(start, mid);
    expectConserved(start, end);
  });

  it('is conserved as every bed binds phosphate and iron, and as airless water draws them back', () => {
    for (const type of ['none', 'sand', 'gravel', 'aqua_soil'] as const) {
      const start = produce(cycledTank(), (draft) => {
        draft.equipment.substrate = freshSubstrate(type, draft.tank.capacity);
        draft.equipment.light.enabled = false;
        draft.resources.phosphate = 5 * draft.resources.water;
        draft.resources.iron = draft.resources.water;
      });
      const bound = run(start, 24 * 14);
      const held = (state: SimulationState): NutrientVector => state.equipment.substrate.nutrients;
      expect(held(bound).iron).toBeGreaterThan(held(start).iron);
      expect(held(bound).phosphate).toBeGreaterThan(held(start).phosphate);
      const airless = run(
        produce(bound, (draft) => {
          draft.resources.food = ofFood(200);
          draft.equipment.filter.enabled = false;
        }),
        24 * 5
      );
      expect(airless.resources.oxygen).toBeLessThan(0.2);
      expect(held(airless).iron).toBeLessThan(held(bound).iron);
      const fed = ofFood(200).nutrients;
      for (const n of ['phosphate', 'iron'] as const) {
        expect(mineralsInPools(bound, n) / mineralsInPools(start, n)).toBeCloseTo(1, 10);
        expect((mineralsInPools(airless, n) - fed[n] + bound.resources.food.nutrients[n]) / mineralsInPools(start, n)).toBeCloseTo(1, 10);
      }
    }
  });

  it('is conserved through the fish that eat the food', () => {
    const start = produce(cycledTank(), (draft) => {
      draft.fish = [tetra('a'), tetra('b'), tetra('c')];
      draft.resources.food = ofFood(0.5);
    });
    const end = run(start, 48);

    expect(end.fish).toHaveLength(3);
    expectConserved(start, end);
  });
});

describe('a bed and the water over it', () => {
  const DAYS = 40;
  const TABBED_ON = 15;

  /** Rooted plants and fish over this bed, in water soft enough to drop no scale. */
  const planted = (type: 'sand' | 'gravel' | 'aqua_soil'): SimulationState =>
    soft(
      produce(cycledTank(), (draft) => {
        draft.equipment.substrate = freshSubstrate(type, draft.tank.capacity);
        draft.plants = (['amazon_sword', 'monte_carlo', 'java_fern'] as const).map((species) => plantRecord({ id: species, species, size: 40 }));
        draft.fish = [tetra('a'), tetra('b'), tetra('c')];
        draft.resources.food = ofFood(1);
        for (const n of NUTRIENTS) draft.resources[n] = 50 * NUTRIENT_HALF_SATURATION[n] * draft.resources.water;
      })
    );

  it.each(['sand', 'gravel', 'aqua_soil'] as const)('conserve N, P, K and Fe each hour and over weeks on %s, roots feeding and tabs pushed in, and every move of the bed’s is a transfer', (type) => {
    let rooted = 0;
    let hardnessTaken = 0;
    let state = planted(type);
    const start = state;
    const [nitrogen, minerals] = [nitrogenInPools(start), mapNutrients((n) => (n === 'nitrate' ? 0 : mineralsInPools(start, n)))];
    const inBed = (tank: SimulationState): number => stockHeld(tank, 'bedHardness');
    let tabs = 0;
    for (let hour = 0; hour < DAYS * 24; hour++) {
      if (hour === TABBED_ON * 24) {
        tabs = 2;
        state = applyAction(state, { type: 'rootTab', count: tabs }).state;
      }
      const { end, transfers } = runHour(state);
      for (const stock of [...BED_NUTRIENT_KEYS, 'bedHardness'] as const) {
        const moves = transfers.flatMap((transfer) => (transfer.resource === stock ? [transfer.delta as number] : []));
        expect(Math.abs(stockHeld(end, stock) - sum([stockHeld(state, stock), ...moves]))).toBeLessThanOrEqual(1e-12 * stockHeld(state, stock));
      }
      for (const { resource, cause, delta } of transfers) {
        if (cause === 'root-uptake' && resource === 'bedNitrate') rooted -= delta as number;
        if (cause === 'uptake' && resource === 'gh') hardnessTaken -= delta as number;
      }
      state = end;
      expect(nitrogenInPools(state) / (nitrogen + nitrogenOfNitrate(tabs * ROOT_TAB.nitrate))).toBeCloseTo(1, 10);
      for (const n of WASTE_NUTRIENTS) expect(mineralsInPools(state, n) / (minerals[n] + tabs * ROOT_TAB[n])).toBeCloseTo(1, 10);
    }

    expect(rooted).toBeGreaterThan(0);
    const tabbed = (tabs * ROOT_TAB.nitrate * CACO3_PER_EQUIVALENT) / MW_NO3;
    expect(alkalinityNetOfNitrogen(state) + inBed(state)).toBeCloseTo(alkalinityNetOfNitrogen(start) + inBed(start) + tabbed, 6);
    expect(state.resources.gh + inBed(state) + hardnessTaken).toBeCloseTo(start.resources.gh + inBed(start), 6);
    if (type === 'aqua_soil') expect(inBed(state)).toBeGreaterThan(0);
  });
});

describe('what a keeper takes out and puts in', () => {
  /** A fouled tank over a bed that holds all it can of everything, its filter clogged and gone septic. */
  const loaded = (): SimulationState =>
    run(
      produce(cycledTank(), (draft) => {
        draft.equipment.substrate = freshSubstrate('gravel', draft.tank.capacity);
        draft.equipment.substrate.organicReserve = portion(LEAN, 30);
        draft.equipment.substrate.nutrients = { nitrate: 400, phosphate: 100, potassium: 200, iron: 50 };
        draft.equipment.filter = { ...draft.equipment.filter, enabled: false, debris: portion(LEAN, 10) };
        draft.resources.waste = portion(LEAN, 5);
        for (const n of NUTRIENTS) draft.resources[n] = 5 * draft.resources.water;
      }),
      48
    );
  const inBed = ({ equipment: { substrate } }: SimulationState): NutrientVector =>
    mapNutrients((n) => substrate.nutrients[n] + substrate.organicReserve.nutrients[n]);

  /** The move took `out` of each nutrient, mg, and `carbon` grams of the pools', beside the blooms that went with it, and the two days after it nothing. */
  function expectTaken(before: SimulationState, after: SimulationState, out: NutrientVector, nitrogen: number, carbon: number): void {
    const later = run(after, 48);
    const [film, left] = [floraContent(before), floraContent(after)];
    expect(nitrogenInPools(before) - nitrogenInPools(after)).toBeCloseTo(nitrogen + nitrogenOfNitrate(film.nitrate - left.nitrate), 10);
    expect(pooled(before).carbon - pooled(after).carbon).toBeCloseTo(carbon, 10);
    expect(nitrogenInPools(later) / nitrogenInPools(after)).toBeCloseTo(1, 10);
    for (const n of WASTE_NUTRIENTS) {
      expect(mineralsInPools(before, n) - mineralsInPools(after, n)).toBeCloseTo(out[n] + film[n] - left[n], 9);
      expect(mineralsInPools(later, n) / mineralsInPools(after, n)).toBeCloseTo(1, 10);
    }
  }

  it('is a share of the water’s and of the mulm on a water change and a gravel vac, what the bed has bound left in it', () => {
    const before = loaded();
    const after = applyAction(before, { type: 'waterChange', amount: 0.4, vacuum: 0.5 }).state;
    const mulm = before.equipment.substrate.organicReserve;
    const out = mapNutrients((n) => 0.4 * inStocks(before, n, FORMS_IN_WATER) + 0.5 * mulm.nutrients[n]);
    const nitrogen = (0.4 * dissolvedNitrogen(before)) / 1000 + 0.5 * nitrogenOfNitrate(mulm.nutrients.nitrate);

    expect(after.equipment.substrate.nutrients).toEqual(before.equipment.substrate.nutrients);
    expectTaken(before, after, out, nitrogen, 0.5 * mulm.carbon);
  });

  it('is all the old bed holds on a swap, against what the new one arrives with', () => {
    const before = loaded();
    const after = sound(rescape(before, 'aqua_soil')).state;
    const bag = inBed({ ...before, equipment: { ...before.equipment, substrate: freshSubstrate('aqua_soil', before.tank.capacity) } });
    const out = mapNutrients((n) => inBed(before)[n] - bag[n]);
    const carbon = before.equipment.substrate.organicReserve.carbon - after.equipment.substrate.organicReserve.carbon;

    expect(inBed(after)).toEqual(bag);
    expectTaken(before, after, out, nitrogenOfNitrate(out.nitrate), carbon);
  });

  it('is all the old filter has trapped and rotted when another is fitted', () => {
    const before = loaded();
    const { debris, septic } = before.equipment.filter;
    const held = addOrganics(debris, septic);
    const after = sound(swapFilter(before, 'canister')).state;

    expect(septic.grams).toBeGreaterThan(0);
    expect(after.equipment.filter.debris.grams + after.equipment.filter.septic.grams).toBe(0);
    expectTaken(before, after, held.nutrients, nitrogenOfNitrate(held.nutrients.nitrate), held.carbon);
  });
});

describe('the film the colonies eat alive', () => {
  const doomed = (species: ColonySpecies, heads: number): Colony => ({ ...stockColony(species, heads), condition: 0.001, load: { ammonia: 1, nitrite: 20, nitrate: 0, co2: 0 } });
  const crowds: Record<string, { colonies: Colony[]; condition?: number; dies?: 'colonies' | 'blooms' }> = {
    'many nerites': { colonies: [stockColony('nerite', 400)] },
    'every grazer at once': { colonies: [stockColony('nerite', 400), stockColony('cherry_shrimp', 2000), stockColony('pest_snail', 2000)] },
    'a colony in its last hour beside one that lives': { colonies: [doomed('nerite', 400), stockColony('cherry_shrimp', 2000)], dies: 'colonies' },
    'nerites over a bloom that dies back as they graze it': { colonies: [stockColony('nerite', 400)], condition: 0.001, dies: 'blooms' },
  };
  /** What an hour fed and left a colony less what it is after it: its bodies, all of it where it died. */
  const bodiesOf = ({ colony, eaten, next }: ColonyHour): Organics => {
    const fed = colonyOrganics({ ...colony, gut: sumOrganics(colony.gut, ...Object.values(eaten)) });
    return next === null ? fed : sumOrganics(fed, scaleOrganics(colonyOrganics(next), -1));
  };
  const filmIn = ({ algae }: SimulationState): Organics => remains(algae.film.budget, bloomParams('film'));
  const amounts = ({ grams, carbon, nutrients }: Organics): number[] => [grams, carbon, ...Object.values(nutrients)];
  const expectSame = (is: Organics, should: Organics, scale: Organics): void => {
    const [got, expected, sizes] = [amounts(is), amounts(should), amounts(scale)];
    got.forEach((amount, i) => expect(Math.abs(amount - expected[i]!)).toBeLessThanOrEqual(1e-12 * sizes[i]!));
  };

  it.each(Object.entries(crowds))('is never more than there is, and leaves the bloom for their guts whole, under %s on a thin one', (_, { colonies, condition = 100, dies }) => {
    for (const thin of [5, 0.1, 1e-6]) {
      let state = produce(createSimulation({ tankCapacity: 40, light: { enabled: true, par: 5, schedule: { startHour: 8, duration: 6 } } }, 1), (draft) => {
        draft.algae.film = bloomAt(draft, 'film', thin, condition);
        if (condition < 100) draft.algae.film.budget.reserve = 0;
        draft.colonies = colonies;
      });
      for (let hour = 0; hour < 14 * 24; hour++) {
        const { flora, livestock, end } = runHour(state);
        const [stood, left] = [filmIn(flora.state), filmIn(end)];
        const eaten = sumOrganics(NO_ORGANICS, ...livestock.colonies.map((colony) => colony.eaten.film));

        if (hour === 0) {
          if (dies === 'blooms') expect([flora.state.algae.film.condition, state.algae.film.condition]).toEqual([100, condition]);
          else expect(eaten.grams).toBeGreaterThan(0);
          expect(end.deaths.colonies.count).toBe(dies === 'colonies' ? 1 : 0);
        }
        amounts(eaten).forEach((amount, i) => expect(amount).toBeLessThanOrEqual(amounts(stood)[i]!));
        const { stores, ...tissue } = end.algae.film.budget;
        for (const held of Object.values({ ...tissue, ...stores })) expect(held).toBeGreaterThanOrEqual(0);
        expectSame(left, sumOrganics(stood, scaleOrganics(eaten, -1)), stood);

        for (const { colony, eaten: meals, next } of livestock.colonies) {
          if (next === null) continue;
          const fed = sumOrganics(colony.gut, ...Object.values(meals));
          expectSame(next.gut, scaleOrganics(fed, next.budget.structure / colony.budget.structure), fed);
        }
        const bodies = livestock.effects.filter(({ cause }) => cause === 'colony-death').map(({ delta }) => delta as Organics);
        const all = livestock.colonies.map(({ found }) => colonyOrganics(found));
        expectSame(sumOrganics(NO_ORGANICS, ...bodies), sumOrganics(NO_ORGANICS, ...livestock.colonies.map(bodiesOf)), sumOrganics(NO_ORGANICS, ...all));
        state = end;
      }
      expect(nonFinitePaths(state)).toEqual([]);
    }
  });
});

describe('carbon mass', () => {
  const starved = (fish: Fish): Fish => ({ ...fish, budget: { ...fish.budget, reserve: 0 } });

  /** Fish feeding, breeding and dying, a planting with a plant dying in it, blooms, and every organic pool, over a gravel bed. */
  const living = (oxygen: number): SimulationState =>
    sealed(
      produce(cycledTank(), (draft) => {
        draft.equipment.substrate = freshSubstrate('gravel', draft.tank.capacity);
        draft.fish = [
          tetra('a'),
          tetra('b'),
          fishRecord({ id: 'old', survivalDraw: 1 }),
          starved(fishRecord({ id: 'fry', size: 15, health: 0.001 })),
          fishRecord({ id: 'angel', species: 'angelfish', size: 60, gut: ofFood(0.01) }),
          holdingEggs(fishRecord({ id: 'mother', species: 'guppy', sex: 'female' }), 2.4),
        ];
        draft.clutches = [
          { id: 'laid', species: 'neon_tetra', eggs: 60, development: 0.5 },
          { id: 'carried', species: 'guppy', eggs: 8, development: 0.9999, motherId: 'mother' },
        ];
        const doomed = plantRecord({ id: 'doomed', species: 'amazon_sword', size: 50, condition: 0.01 });
        doomed.budget.reserve = 0;
        draft.plants = [plantRecord({ id: 'fern', species: 'java_fern', size: 60 }), doomed];
        draft.colonies = [
          { ...stockColony('pest_snail', 200), condition: 40 },
          { ...stockColony('nerite', 3), condition: 0.001, load: { ammonia: 1, nitrite: 20, nitrate: 0, co2: 0 } },
        ];
        for (const kind of ALGAE_KINDS) draft.algae[kind] = bloomAt(draft, kind, 20);
        draft.resources.food = ofFood(0.5);
        draft.resources.waste = portion(LEAN, 2);
        draft.resources.nitrate = 10 * draft.resources.water;
        draft.resources.phosphate = 1 * draft.resources.water;
        draft.resources.potassium = 10 * draft.resources.water;
        draft.resources.iron = 0.2 * draft.resources.water;
        draft.resources.oxygen = oxygen;
      })
    );

  it.each([
    ['aerated', 8],
    ['anoxic', 0],
  ])(
    'is conserved across whole ticks in a sealed %s tank — livestock eating, burning, breeding and dying, the flora fixing, respiring, shedding and dying, spores landing, every pool rotting and settling',
    (_name, oxygen) => {
      const start = living(oxygen);
      const end = sealedHours(start, 48);

      expect(end.fish.map((f) => f.id)).not.toContain('fry');
      expect(end.plants.map((p) => p.id)).not.toContain('doomed');
      expect(end.colonies.map((c) => c.species)).not.toContain('nerite');
      expect(end.clutches.find((clutch) => clutch.id === 'laid')?.eggs ?? 0).toBeLessThan(60);
      expect(end.resources.food.grams).toBeLessThan(start.resources.food.grams);
      expect(end.equipment.substrate.organicReserve.grams).toBeGreaterThan(start.equipment.substrate.organicReserve.grams);
      expect(carbonIn(end) / carbonIn(start)).toBeCloseTo(1, 10);
    }
  );

  it('is conserved as a stopped filter holds what rots in it, and as it runs again', () => {
    const start = sealed(
      produce(cycledTank(), (draft) => {
        draft.equipment.filter = { ...draft.equipment.filter, enabled: false, debris: portion(LEAN, 20) };
        draft.resources.carrion = portion(LEAN, 1);
      })
    );
    const off = sealedHours(start, 96);
    const on = sealedHours(produce(off, (draft) => void (draft.equipment.filter.enabled = true)), 48);
    expect(off.equipment.filter.septic.carbon).toBeGreaterThan(0);
    for (const state of [off, on]) expect(carbonIn(state) / carbonIn(start)).toBeCloseTo(1, 10);
  });

  it.each([
    ['hard water stripped of its CO₂', 10, 0.01],
    ['water without KH', 0, 1.2],
  ])('is conserved as a month of evaporation draws down an open tank of %s', (_name, tapKh, co2) => {
    const start = produce(
      createSimulation({ tankCapacity: 5, tapKh, tapGh: 0, substrate: { type: 'none' }, lid: { type: 'none' }, ato: { enabled: false } }),
      (draft) => {
        draft.resources.co2 = co2;
      }
    );
    const end = sealedHours(start, 30 * 24);

    expect(end.resources.water).toBeLessThan(0.8 * start.resources.water);
    expect(carbonIn(end) / carbonIn(start)).toBeCloseTo(1, 9);
  });

  it('closes in a sealed tank stocked past the oxygen it holds, which its breathing runs to nothing and never below', () => {
    const start = produce(living(8), (draft) => {
      draft.fish.push(...Array.from({ length: 40 }, (_, i) => tetra(`crowd-${i}`)));
      draft.resources.food = ofFood(10);
      draft.equipment.light.enabled = false;
    });
    let end = start;
    for (let hour = 0; hour < 48; hour++) {
      const { oxygen } = end.resources;
      const next = airless(() => runHour(end));
      end = next.end;
      expect(oxygen + next.source.oxygen).toBeCloseTo(end.resources.oxygen, 12);
      expect(oxygen + next.source.oxygen).toBeGreaterThanOrEqual(0);
    }

    expect(end.resources.oxygen).toBeLessThan(0.05);
    expect(carbonIn(end) / carbonIn(start)).toBeCloseTo(1, 10);
  });

  it.each([
    ['leaner', 0.03, 5],
    ['richer', 0.12, 100],
  ])(
    'is conserved with nitrogen and every mineral as fish eat a recipe %s in nitrogen and phosphorus than their bodies',
    (_name, nitrogen, phosphate) => {
      const nitrate = (FOOD_RECIPE.nutrients.nitrate * nitrogen) / FOOD_NITROGEN_FRACTION;
      const recipe = { ...FOOD_RECIPE, nutrients: { ...FOOD_RECIPE.nutrients, nitrate, phosphate } };
      const start = sealed(
        produce(cycledTank(), (draft) => {
          draft.fish = [tetra('a'), fishRecord({ id: 'angel', species: 'angelfish', size: 40 })];
          draft.resources.food = portion(recipe, 0.5);
        })
      );
      const end = sealedHours(start, 48);

      expect(end.fish).toHaveLength(2);
      expect(end.resources.food.grams).toBeLessThan(start.resources.food.grams);
      expect(carbonIn(end) / carbonIn(start)).toBeCloseTo(1, 10);
      expect(nitrogenInPools(end) / nitrogenInPools(start)).toBeCloseTo(1, 10);
      for (const n of WASTE_NUTRIENTS) expect(mineralsInPools(end, n) / mineralsInPools(start, n)).toBeCloseTo(1, 10);
    }
  );

  it('closes with nitrogen and every mineral over a hot tank’s two months, net of its food, as heat starves its fish and melts its carpet', () => {
    const start = sealed(
      stock(
        colonised(
          createSimulation(
            {
              tankCapacity: 75,
              initialTemperature: 32,
              roomTemperature: 32,
              heater: { enabled: false },
              filter: { enabled: true, type: 'hob' },
              light: { enabled: true, par: 70, schedule: { startHour: 10, duration: 8 } },
              substrate: { type: 'sand' },
            },
            1
          )
        ),
        ...times(5, { type: 'addPlant', species: 'monte_carlo' }),
        ...times(3, { type: 'addPlant', species: 'java_fern' }),
        ...times(8, { type: 'addFish', species: 'neon_tetra', sex: 'female' }),
        ...times(4, { type: 'addFish', species: 'corydoras', sex: 'female' }),
        ...times(6, { type: 'addFish', species: 'guppy', sex: 'male' })
      )
    );
    let state = start;
    let fed: Organics = ofFood(0);
    for (let hour = 0; hour < 60 * 24; hour++) {
      const meal = ofFood(hour % 24 === 0 ? 0.01 * totalFishMass(state.fish) : 0);
      fed = addOrganics(fed, meal);
      const aired = produce(state, (draft) => {
        draft.resources.food = addOrganics(draft.resources.food, meal);
        draft.resources.oxygen = 8;
      });
      state = airless(() => tick(aired));
    }

    expect(state.fish.length).toBeLessThan(start.fish.length);
    expect(state.plants.filter((p) => p.species === 'monte_carlo')).toHaveLength(0);
    expect((carbonIn(state) - fed.carbon) / carbonIn(start)).toBeCloseTo(1, 10);
    expect((nitrogenInPools(state) - nitrogenOfNitrate(fed.nutrients.nitrate)) / nitrogenInPools(start)).toBeCloseTo(1, 10);
    for (const n of WASTE_NUTRIENTS) {
      expect((mineralsInPools(state, n) - fed.nutrients[n]) / mineralsInPools(start, n)).toBeCloseTo(1, 10);
    }
  });

  it('closes with oxygen in a sealed tank injected and lit far past what the air would hold', () => {
    const start = sealed(
      produce(
        createSimulation({
          tankCapacity: 40,
          substrate: { type: 'none' },
          light: { enabled: true, par: 200, schedule: { startHour: 0, duration: 24 } },
          co2Generator: { enabled: true, bubbleRate: 5, schedule: { startHour: 0, duration: 24 } },
        }),
        (draft) => {
          draft.plants = Array.from({ length: 12 }, (_, i) => {
            const plant = plantRecord({ id: `sword-${i}`, species: 'amazon_sword', size: 80 });
            plant.budget.reserve = 0;
            return plant;
          });
          for (const n of NUTRIENTS) draft.resources[n] = 100 * draft.resources.water;
        }
      )
    );
    const end = sealedHours(start, 12);
    const injected = 12 * 5 * CO2_MASS_RATE;
    const oxygenGained = (end.resources.oxygen - start.resources.oxygen) * end.resources.water;
    const carbonGained = (dissolvedCarbon(end) - dissolvedCarbon(start)) * C_TO_CO2_MASS_RATIO * 1000;

    expect(end.resources.co2).toBeGreaterThan(100);
    expect(end.resources.oxygen).toBeGreaterThan(20);
    expect(nonFinitePaths(end)).toEqual([]);
    expect((carbonIn(end) - carbonIn(start)) / (injected / C_TO_CO2_MASS_RATIO / 1000)).toBeCloseTo(1, 10);
    expect(oxygenGained / (CO2_TO_O2_MASS_RATIO * (injected - carbonGained))).toBeCloseTo(1, 5);
  });

  it('is conserved as aqua soil, driftwood and the nitrifiers spend bicarbonate, and grows by the carbonate a rock dissolves', () => {
    const start = produce(
      createSimulation({
        tankCapacity: 100,
        tapKh: 5,
        tapGh: 3,
        lid: { type: 'sealed' },
        substrate: { type: 'aqua_soil' },
        hardscape: { items: [{ id: 'wood', type: 'driftwood' }] },
      }),
      (draft) => {
        draft.resources.ammonia = 200;
        draft.resources.surfaceComammox = 5000;
        draft.resources.surfaceNob = 5000;
      }
    );
    const end = sealedHours(start, 48);
    expect(end.resources.kh).toBeLessThan(0.8 * start.resources.kh);
    expect(end.resources.co2).toBeGreaterThan(5 * start.resources.co2);
    expect(carbonIn(end) / carbonIn(start)).toBeCloseTo(1, 9);

    const rocky = sealed(
      createSimulation({ tankCapacity: 100, tapKh: 1, substrate: { type: 'none' }, hardscape: { items: [{ id: 'rock', type: 'calcite_rock' }] } })
    );
    const dissolved = sealedHours(rocky, 48);
    const rock = dissolved.resources.gh - rocky.resources.gh;
    expect(rock).toBeGreaterThan(0);
    expect((carbonIn(dissolved) - carbonIn(rocky)) / (((rock / MW_CACO3) * MW_C) / 1000)).toBeCloseTo(1, 9);
  });

  it('leaves with the scale a sealed tank of hard water stripped of its CO₂ drops, a carbonate for each calcium', () => {
    const start = produce(createSimulation({ tankCapacity: 100, tapKh: 10, tapGh: 12, substrate: { type: 'none' }, lid: { type: 'sealed' } }), (draft) => {
      draft.resources.co2 = 0.01;
    });
    const end = sealedHours(start, 48);
    const scale = start.resources.gh - end.resources.gh;

    expect(scale).toBeGreaterThan(0);
    expect((alkalinityNetOfNitrogen(start) - alkalinityNetOfNitrogen(end)) / scale).toBeCloseTo(1, 6);
    expect((carbonIn(start) - carbonIn(end)) / (((scale / MW_CACO3) * MW_C) / 1000)).toBeCloseTo(1, 6);
    expect(end.resources.co2).toBeGreaterThan(start.resources.co2);
    expect(getPh(end.resources)).toBeLessThan(getPh(start.resources));
  });

  it('is taken past the free CO₂ by a sealed bicarbonate user, its KH standing and its pH climbing', () => {
    const start = sealed(
      produce(createSimulation({ tankCapacity: 100, tapKh: 6, substrate: { type: 'none' }, light: { enabled: true, par: 200, schedule: { startHour: 0, duration: 24 } } }), (draft) => {
        draft.plants = [1, 2].map((i) => plantRecord({ id: `sword-${i}`, species: 'amazon_sword', size: 60 }));
        for (const n of NUTRIENTS) draft.resources[n] = 50 * draft.resources.water;
      })
    );
    const end = sealedHours(start, 24);
    const { water } = end.resources;
    const nitrogen = (tank: SimulationState): number => alkalinityNetOfNitrogen(tank) / water;

    expect(floraCarbon(end) - floraCarbon(start)).toBeGreaterThan(2 * asCarbon(start.resources.co2 * water));
    expect(getPh(end.resources)).toBeGreaterThan(getPh(start.resources) + 0.3);
    expect(nitrogen(end)).toBeCloseTo(nitrogen(start), 9);
    expect(carbonIn(end) / carbonIn(start)).toBeCloseTo(1, 10);
  });

  it('travels intact from the flora into what it sheds and what it leaves dead', () => {
    const sword = plantRecord({ id: 'sword', species: 'amazon_sword', size: 50 });
    const p = plantParams('amazon_sword');
    const held = CH2O_TO_C_MASS_RATIO * floraOrganics(sword.budget);
    for (const condition of [40, 0]) {
      const loss = loseFlora(sword.budget, p, condition);
      const kept = loss.survivor === null ? 0 : CH2O_TO_C_MASS_RATIO * floraOrganics(loss.survivor);
      expect(loss.shed.carbon).toBeGreaterThan(0);
      expect(kept + loss.shed.carbon + loss.died.carbon).toBeCloseTo(held, 12);
    }
  });

  it('stays in the tank as the bed is stirred up', () => {
    const settled = sealedHours(
      sealed(
        produce(cycledTank(), (draft) => {
          draft.equipment.substrate = freshSubstrate('gravel', draft.tank.capacity);
          draft.resources.waste = addOrganics(portion(LEAN, 5), ofFood(5));
        })
      ),
      48
    );
    const stirred = sound(disturbBed(settled, 'removePlant', 0.4)).state;

    expect(stirred.resources.waste.carbon).toBeGreaterThan(settled.resources.waste.carbon);
    expect(carbonIn(stirred) / carbonIn(settled)).toBeCloseTo(1, 12);
  });

  describe('as ledger entries', () => {
    const inert = sealed(
      produce(createSimulation({ tankCapacity: 150 }), (draft) => {
        draft.resources.co2 = 20;
      })
    );

    it('takes in exactly the carbon fed', () => {
      const fed = applyAction(inert, { type: 'feed', amount: 2 }).state;
      expect(carbonIn(fed) - carbonIn(inert)).toBeCloseTo(2 * FOOD_CARBON_FRACTION, 12);
    });

    it('trades with the air exactly the CO2 gas exchange moves', () => {
      const opened = openHour(inert);
      const { state, held } = opened.tank;
      const crossing = surfaceExchange(state.resources, gasHours(state, opened.conditions), netSource(held));
      const exchanged = netSource(crossing.filter((effect) => effect.cause === 'gas-exchange-co2')).co2;
      expect(exchanged).toBeLessThan(0);
      expect(carbonIn(tick(inert)) - carbonIn(inert)).toBeCloseTo((exchanged * inert.resources.water) / C_TO_CO2_MASS_RATIO / 1000, 12);
    });

    it('takes in exactly the CO2 the injector meters', () => {
      const injecting = produce(inert, (draft) => {
        draft.equipment.co2Generator = {
          ...draft.equipment.co2Generator,
          enabled: true,
          bubbleRate: 2,
          schedule: { startHour: 0, duration: 24 },
        };
      });
      const injected = (2 * CO2_MASS_RATE) / C_TO_CO2_MASS_RATIO / 1000;
      expect(carbonIn(airless(() => tick(injecting))) - carbonIn(injecting)).toBeCloseTo(injected, 12);
    });

    it('lets a water change carry out its share of the CO2 and the green water and bring in the tap’s, bicarbonate and all, and the vacuum its share of the mulm', () => {
      const tank = produce(inert, (draft) => {
        draft.equipment.substrate = freshSubstrate('gravel', draft.tank.capacity);
        draft.algae.greenWater = bloomAt(draft, 'greenWater', 30);
      });
      const changed = applyAction(tank, { type: 'waterChange', amount: 0.3, vacuum: 0.5 }).state;
      const greenWater = CH2O_TO_C_MASS_RATIO * floraOrganics(tank.algae.greenWater.budget);
      const { tapWaterTemperature, tapKh, roomCo2 } = tank.environment;
      const tap = gasSaturation(tapWaterTemperature, roomCo2).co2;
      const tapIn = asCarbon(totalCarbon(tap, tapKh) * 0.3 * tank.resources.water);
      const out = 0.3 * (dissolvedCarbon(tank) + greenWater) + 0.5 * tank.equipment.substrate.organicReserve.carbon;

      expect(carbonIn(tank) - carbonIn(changed)).toBeCloseTo(out - tapIn, 11);
    });

    it('takes a removed fish, sold fry and a pulled plant out exactly, bodies, guts and broods', () => {
      const tank = produce(cycledTank(), (draft) => {
        draft.fish = [
          holdingEggs(fishRecord({ id: 'mother', species: 'guppy', sex: 'female', gut: ofFood(0.01) }), 2.4),
          fishRecord({ id: 'fry', species: 'guppy', size: 20, gut: ofFood(0.001) }),
          tetra('adult'),
        ];
        draft.clutches = [{ id: 'carried', species: 'guppy', eggs: 12, development: 0.3, motherId: 'mother' }];
        draft.plants = [plantRecord({ id: 'fern', species: 'java_fern', size: 60 })];
      });
      const removed = applyAction(tank, { type: 'removeFish', fishId: 'mother' }).state;
      const sold = applyAction(tank, { type: 'sellFry' }).state;
      const pulled = applyAction(tank, { type: 'removePlant', plantId: 'fern' }).state;

      expect(carbonIn(tank) - carbonIn(removed)).toBeCloseTo(livestockOrganics({ fish: [tank.fish[0]], clutches: tank.clutches }).carbon, 12);
      expect(carbonIn(tank) - carbonIn(sold)).toBeCloseTo(livestockOrganics({ fish: [tank.fish[1]], clutches: [] }).carbon, 12);
      expect(carbonIn(tank) - carbonIn(pulled)).toBeCloseTo(CH2O_TO_C_MASS_RATIO * floraOrganics(tank.plants[0].budget), 12);
    });
  });
});

describe('a planting over a charged bed', () => {
  const GROWING_DAYS = 10;
  const LIT_DAYS = 30;
  const BLACKOUT_DAYS = 90;
  let start: SimulationState;
  let growing: SimulationState;
  let grown: SimulationState;
  let dark: SimulationState;
  beforeAll(() => {
    start = produce(cycledTank(), (draft) => {
      draft.equipment.substrate = freshSubstrate('aqua_soil', draft.tank.capacity);
      draft.plants = (['java_fern', 'amazon_sword', 'monte_carlo', 'anubias'] as const).map((species) =>
        plantRecord({ id: species, species, size: 40 })
      );
      draft.resources.nitrate = 10 * draft.resources.water;
      draft.resources.phosphate = 1 * draft.resources.water;
      draft.resources.potassium = 10 * draft.resources.water;
      draft.resources.iron = 0.2 * draft.resources.water;
    });
    growing = run(start, GROWING_DAYS * 24);
    grown = run(growing, (LIT_DAYS - GROWING_DAYS) * 24);
    dark = run(
      produce(grown, (draft) => {
        draft.equipment.light.enabled = false;
      }),
      BLACKOUT_DAYS * 24
    );
  });

  const tissue = (state: SimulationState): number => state.plants.reduce((sum, plant) => sum + plant.budget.structure, 0);

  it('grows under the lamp, the sword drawing the bed down past its leak', () => {
    const leakedOnly =
      start.equipment.substrate.nutrients.potassium * (1 - BED_LEAK_RATE) ** (GROWING_DAYS * 24);
    expect(tissue(growing)).toBeGreaterThan(tissue(start));
    expect(growing.equipment.substrate.nutrients.potassium).toBeLessThan(leakedOnly);
  });

  it('conserves nitrogen through the bed’s leak, growth, spores, shedding and death, the blooms drawing beside the plants', () => {
    for (const state of [growing, grown, dark]) {
      expect(nitrogenInPools(state) / nitrogenInPools(start)).toBeCloseTo(1, 10);
    }
  });

  it('conserves every mineral the same way', () => {
    for (const state of [growing, grown, dark]) {
      for (const n of WASTE_NUTRIENTS) expect(mineralsInPools(state, n) / mineralsInPools(start, n)).toBeCloseTo(1, 10);
    }
  });

  it('never takes a nutrient below zero or off the number line', () => {
    for (const state of [growing, grown, dark]) {
      for (const n of NUTRIENTS) {
        expect(state.resources[n]).toBeGreaterThanOrEqual(0);
        expect(state.equipment.substrate.nutrients[n]).toBeGreaterThanOrEqual(0);
      }
      expect(nonFinitePaths(state)).toEqual([]);
    }
  });
});

describe('blooms and their crash', () => {
  const LIT_DAYS = 10;
  const BLACKOUT_DAYS = 20;
  let start: SimulationState;
  let bloomed: SimulationState;
  let crashed: SimulationState;
  let peakAmmonia = 0;
  let dieBacks = 0;
  beforeAll(() => {
    start = soft(produce(cycledTank(), (draft) => {
      for (const kind of ALGAE_KINDS) draft.algae[kind] = bloomAt(draft, kind, 1);
      draft.resources.nitrate = 10 * draft.resources.water;
      draft.resources.phosphate = 1 * draft.resources.water;
      draft.resources.potassium = 10 * draft.resources.water;
      draft.resources.iron = 0.2 * draft.resources.water;
    }));
    bloomed = run(start, LIT_DAYS * 24);
    crashed = produce(bloomed, (draft) => {
      draft.equipment.light.enabled = false;
    });
    for (let hour = 0; hour < BLACKOUT_DAYS * 24; hour++) {
      const before = crashed;
      crashed = tick(crashed);
      peakAmmonia = Math.max(peakAmmonia, crashed.resources.ammonia);
      dieBacks += ALGAE_KINDS.filter((kind) => before.algae[kind].condition < 100 && crashed.algae[kind].condition === 100).length;
    }
  });

  it('grow on the water and fade in the dark, every kind, until one dies back, their tissue fouling the water', () => {
    expect(bloomsTissue(bloomed)).toBeGreaterThan(bloomsTissue(start));
    expect(bloomed.resources.nitrate).toBeLessThan(start.resources.nitrate);
    for (const kind of ALGAE_KINDS) {
      expect(crashed.algae[kind].budget.structure).toBeLessThan(bloomed.algae[kind].budget.structure / 2);
    }
    expect(dieBacks).toBeGreaterThan(0);
    expect(peakAmmonia).toBeGreaterThan(bloomed.resources.ammonia);
  });

  it('conserves nitrogen, every mineral and KH net of nitrogen through the blooms, the crash and the die-back’s rot', () => {
    for (const state of [bloomed, crashed]) {
      expect(nitrogenInPools(state) / nitrogenInPools(start)).toBeCloseTo(1, 10);
      for (const n of WASTE_NUTRIENTS) expect(mineralsInPools(state, n) / mineralsInPools(start, n)).toBeCloseTo(1, 10);
      expect(alkalinityNetOfNitrogen(state) / alkalinityNetOfNitrogen(start)).toBeCloseTo(1, 10);
    }
  });
});

describe('a bloom fed on ammonia', () => {
  let start: SimulationState;
  let fed: SimulationState;
  beforeAll(() => {
    start = produce(createSimulation({ tankCapacity: 150 }), (draft) => {
      draft.algae.greenWater = bloomAt(draft, 'greenWater', 1);
      draft.resources.ammonia = 2 * draft.resources.water;
      draft.resources.phosphate = 1 * draft.resources.water;
      draft.resources.potassium = 10 * draft.resources.water;
      draft.resources.iron = 0.2 * draft.resources.water;
    });
    fed = run(start, 12);
  });

  it('builds the ammonia the water loses into its tissue and what sinks of it, with no nitrate to take', () => {
    const tissueNitrogen = (state: SimulationState): number =>
      ((floraContent(state).nitrate + pooled(state).nutrients.nitrate) / MW_NO3) * MW_N;
    const ammoniaNitrogen = (state: SimulationState): number => (state.resources.ammonia / MW_NH3) * MW_N;

    const gained = tissueNitrogen(fed) - tissueNitrogen(start);
    const lost = ammoniaNitrogen(start) - ammoniaNitrogen(fed);

    expect(start.resources.nitrate).toBe(0);
    expect(gained / lost).toBeCloseTo(1, 2);
  });

  it('conserves nitrogen through the ammonia it builds into tissue', () => {
    expect(nitrogenInPools(fed) / nitrogenInPools(start)).toBeCloseTo(1, 10);
  });

  it('lands what sinks of it in the bed as mulm, and over a bare floor in the waste', () => {
    for (const type of ['gravel', 'none'] as const) {
      const over = produce(start, (draft) => {
        draft.equipment.substrate = freshSubstrate(type, draft.tank.capacity);
      });
      const settled = runHour(over).transfers.reduce((sum, effect) => (effect.cause === 'algae-settling' ? sum + deltaOf(effect) : sum), 0);
      const still = runHour(produce(over, (draft) => void (draft.algae.greenWater = bloomAt(draft, 'greenWater', 0)))).end;
      const end = tick(over);
      const gained = (pool: (state: SimulationState) => Organics): number => pool(end).grams - pool(still).grams;
      const mulm = gained(({ equipment }) => equipment.substrate.organicReserve);
      const waste = gained(({ resources }) => resources.waste);

      expect(settled).toBeGreaterThan(0);
      expect((type === 'none' ? waste : mulm) / settled).toBeCloseTo(1, 2);
      expect((type === 'none' ? mulm : waste) / settled).toBeCloseTo(0, 2);
    }
  });
});

describe('alkalinity around the nitrogen loop', () => {
  const LIT_DAYS = 10;
  const BLACKOUT_DAYS = 5;
  let start: SimulationState;
  let lit: SimulationState;
  let dark: SimulationState;
  beforeAll(() => {
    start = soft(produce(cycledTank(), (draft) => {
      draft.equipment.substrate = {
        ...freshSubstrate('gravel', draft.tank.capacity),
        nutrients: { ...ROOT_TAB },
      };
      draft.fish = [tetra('a'), tetra('b'), tetra('c')];
      draft.resources.food = ofFood(2);
      draft.plants = (['java_fern', 'amazon_sword', 'monte_carlo'] as const).map((species) =>
        plantRecord({ id: species, species, size: 40 })
      );
      for (const kind of ALGAE_KINDS) draft.algae[kind] = bloomAt(draft, kind, 1);
      draft.resources.nitrate = 10 * draft.resources.water;
      draft.resources.phosphate = 1 * draft.resources.water;
      draft.resources.potassium = 10 * draft.resources.water;
      draft.resources.iron = 0.2 * draft.resources.water;
    }));
    lit = run(start, LIT_DAYS * 24);
    dark = run(
      produce(lit, (draft) => {
        draft.equipment.light.enabled = false;
      }),
      BLACKOUT_DAYS * 24
    );
  });

  it('moves KH exactly as far as the charge on the inorganic nitrogen moves, through gills, growth from the water and the bed, shedding and rot', () => {
    const leakedOnly =
      start.equipment.substrate.nutrients.nitrate * (1 - BED_LEAK_RATE) ** (LIT_DAYS * 24);
    expect(lit.equipment.substrate.nutrients.nitrate).toBeLessThan(leakedOnly);

    for (const state of [lit, dark]) {
      expect(state.resources.kh).toBeGreaterThan(0);
      expect(Math.abs(state.resources.kh - start.resources.kh)).toBeGreaterThan(1);
      expect(alkalinityNetOfNitrogen(state) / alkalinityNetOfNitrogen(start)).toBeCloseTo(1, 10);
    }
  });
});

describe('a tank whose KH has run out', () => {
  it('moves KH with the charge on its nitrogen past zero, no acid lost to a floor', () => {
    const start = produce(createSimulation({ tankCapacity: 100, tapKh: 0, substrate: { type: 'none' } }), (draft) => {
      draft.resources.kh = 0;
      draft.resources.ammonia = 5 * draft.resources.water;
      draft.resources.surfaceComammox = 50000;
      draft.resources.surfaceNob = 50000;
    });
    const spent = run(start, 5 * 24);

    expect(spent.resources.nitrate).toBeGreaterThan(start.resources.nitrate);
    expect(spent.resources.kh).toBeLessThan(0);
    expect(alkalinityNetOfNitrogen(spent)).toBeCloseTo(alkalinityNetOfNitrogen(start), 6);
  });
});

describe('crowded blooms in water rich in everything', () => {
  const crowded = produce(cycledTank(), (draft) => {
    for (const kind of ALGAE_KINDS) draft.algae[kind] = bloomAt(draft, kind, 95);
    for (const n of NUTRIENTS) draft.resources[n] = 1000 * NUTRIENT_HALF_SATURATION[n] * draft.resources.water;
  });
  const planted = produce(crowded, (draft) => {
    draft.plants = (
      [
        ['java_fern', 60],
        ['amazon_sword', 99],
        ['monte_carlo', 60],
      ] as const
    ).map(([species, size]) => plantRecord({ id: species, species, size }));
  });

  const expectBounded = (fill: number, { budget, condition }: { budget: FloraState; condition: number }): void => {
    expect(fill).toBeGreaterThanOrEqual(0);
    expect(fill).toBeLessThanOrEqual(100);
    expect(condition).toBeGreaterThanOrEqual(0);
    expect(condition).toBeLessThanOrEqual(100);
    for (const held of [budget.structure, budget.reserve, budget.offshootBuffer, ...Object.values(budget.stores)]) {
      expect(held).toBeGreaterThanOrEqual(0);
    }
  };

  const keepBounded = (start: SimulationState): SimulationState => {
    let state = start;
    for (let hour = 0; hour < 48; hour++) {
      state = tick(state);
      for (const kind of ALGAE_KINDS) expectBounded(bloomCoverage(state, kind), state.algae[kind]);
      for (const plant of state.plants) expectBounded(sizeOf(plant), plant);
    }
    return state;
  };

  it('keep coverage within [0, 100], condition within [0, 100] and every pool of the budget ≥ 0', () => {
    keepBounded(crowded);
  });

  it('keep those bounds over a planting, every plant within a full unit, every figure finite', () => {
    expect(nonFinitePaths(keepBounded(planted))).toEqual([]);
  });
});

describe('the keeper’s hands on the blooms', () => {
  const coated = produce(cycledTank(), (draft) => {
    for (const kind of ALGAE_KINDS) draft.algae[kind] = bloomAt(draft, kind, 50);
    draft.resources.ammonia = 0.5 * draft.resources.water;
    draft.resources.nitrate = 20 * draft.resources.water;
  });
  const tissueNitrogen = (state: SimulationState): number => (floraContent(state).nitrate / MW_NO3) * MW_N;

  it('export with a water change exactly the nitrogen the water and the green water in it carry out', () => {
    const share = 0.3;
    const changed = applyAction(coated, { type: 'waterChange', amount: share }).state;
    const greenWater =
      (floraNutrients(coated.algae.greenWater.budget, bloomParams('greenWater')).nitrate / MW_NO3) *
      MW_N;
    const exported = share * (dissolvedNitrogen(coated) + greenWater);

    expect(changed.algae.film).toEqual(coated.algae.film);
    expect((nitrogenInPools(coated) - nitrogenInPools(changed)) * 1000).toBeCloseTo(exported, 9);
    expect(tissueNitrogen(coated) - tissueNitrogen(changed)).toBeCloseTo(share * greenWater, 9);
  });

  it('keep every gram of a scrub in the tank as waste, its stores with it and KH untouched', () => {
    const scrubbed = applyAction(coated, { type: 'scrubAlgae' }).state;
    expect(bloomCoverage(scrubbed, 'film')).toBeLessThan(bloomCoverage(coated, 'film'));
    expect(scrubbed.algae.greenWater).toEqual(coated.algae.greenWater);
    expect(scrubbed.resources.kh).toBe(coated.resources.kh);
    expect(nitrogenInPools(scrubbed) / nitrogenInPools(coated)).toBeCloseTo(1, 12);
    expect(carbonInPools(scrubbed) / carbonInPools(coated)).toBeCloseTo(1, 12);
    expect(alkalinityNetOfNitrogen(scrubbed) / alkalinityNetOfNitrogen(coated)).toBeCloseTo(1, 12);
    for (const n of WASTE_NUTRIENTS) expect(mineralsInPools(scrubbed, n) / mineralsInPools(coated, n)).toBeCloseTo(1, 12);
  });
});

describe('a plant dying in the dark', () => {
  const start = soft(produce(cycledTank(), (draft) => {
    const doomed = plantRecord({ id: 'sword', species: 'amazon_sword', size: 50, condition: 0.01 });
    doomed.budget.reserve = 0;
    draft.plants = [doomed];
    draft.equipment.light.enabled = false;
    draft.resources.nitrate = 20 * draft.resources.water;
  }));
  const end = tick(start);

  it('leaves its stores in the waste with its tissue, nitrogen and KH net of it conserved', () => {
    expect(end.plants).toHaveLength(0);
    expect(end.logs.some((log) => log.event === 'plant-died')).toBe(true);
    expect(nitrogenInPools(end) / nitrogenInPools(start)).toBeCloseTo(1, 12);
    expect(alkalinityNetOfNitrogen(end) / alkalinityNetOfNitrogen(start)).toBeCloseTo(1, 12);
  });
});

describe('a fresh tank with no iron', () => {
  let state: SimulationState;
  beforeAll(() => {
    state = run(
      produce(createSimulation({ tankCapacity: 100 }), (draft) => {
        draft.resources.ammonia = 2 * draft.resources.water;
        draft.resources.nitrate = 10 * draft.resources.water;
        draft.resources.phosphate = 1 * draft.resources.water;
        draft.resources.potassium = 5 * draft.resources.water;
      }),
      60 * 24
    );
  });

  it('builds no spore in sixty days, and so holds nothing for one', () => {
    expect(state.resources.iron).toBe(0);
    for (const kind of ALGAE_KINDS) {
      expect(state.algae[kind].budget.structure).toBe(0);
      for (const n of NUTRIENTS) expect(state.algae[kind].budget.stores[n]).toBe(0);
    }
  });
});

describe('an offshoot bought out of the buffer and the stores', () => {
  let start: SimulationState;
  let budded: SimulationState;
  beforeAll(() => {
    start = produce(cycledTank(20), (draft) => {
      const fern = plantRecord({ id: 'fern', species: 'java_fern', size: 99 });
      fern.budget.offshootBuffer = offshootStructure('java_fern');
      draft.plants = [fern];
      draft.resources.nitrate = 10 * draft.resources.water;
      draft.resources.phosphate = 0.04 * draft.resources.water;
      draft.resources.potassium = 10 * draft.resources.water;
      draft.resources.iron = 0.2 * draft.resources.water;
    });
    budded = tick(start);
  });

  it('is born at its growth form’s offshoot size, full condition, beside its parent', () => {
    expect(budded.plants).toHaveLength(2);
    expect(budded.plants[1].budget.structure).toBeCloseTo(offshootStructure('java_fern'), 12);
    expect(budded.plants[1].parentId).toBe('fern');
  });

  it('conserves nitrogen and every mineral through the purchase', () => {
    expect(nitrogenInPools(budded) / nitrogenInPools(start)).toBeCloseTo(1, 10);
    for (const n of WASTE_NUTRIENTS) expect(mineralsInPools(budded, n) / mineralsInPools(start, n)).toBeCloseTo(1, 10);
  });
});

describe('everything a keeper does', () => {
  /** A tank with something in every stock for an act to move, and somebody of every kind in it. */
  const full = (): SimulationState =>
    run(
      produce(createSimulation({ tankCapacity: 150, autoDoser: { enabled: true }, autoFeeder: { enabled: true }, substrate: { type: 'aqua_soil' } }, 1), (draft) => {
        Object.assign(draft, colonised(draft, 0.5));
        draft.equipment.hardscape.items = [createHardscapeItem('wood', 'driftwood'), createHardscapeItem('rock', 'neutral_rock')];
        draft.equipment.filter.debris = portion(LEAN, 4);
        draft.equipment.substrate.organicReserve = portion(LEAN, 20);
        draft.resources.carrion = portion(LEAN, 2);
        draft.resources.waste = portion(LEAN, 2);
        for (const n of NUTRIENTS) draft.resources[n] = 2 * draft.resources.water;
        draft.resources.water *= 0.9;
        draft.fish = [tetra('a'), tetra('b'), fishRecord({ id: 'fry', species: 'guppy', size: 20 })];
        draft.colonies = [stockColony('nerite', 6)];
        draft.plants = (['amazon_sword', 'java_fern'] as const).map((species) => plantRecord({ id: species, species, size: 70 }));
        for (const kind of ALGAE_KINDS) draft.algae[kind] = bloomAt(draft, kind, 30);
      }),
      3
    );

  const ACTS: { [T in ActionType]: (state: SimulationState) => Omit<Extract<Action, { type: T }>, 'type'> } = {
    feed: () => ({ amount: 0.5 }),
    topOff: () => ({}),
    waterChange: () => ({ amount: 0.3, vacuum: 0.4 }),
    dose: () => ({ amountMl: 5 }),
    doseAmmonia: () => ({ ppm: 0.2 }),
    rootTab: () => ({ count: 2 }),
    scrubAlgae: () => ({}),
    filterClean: () => ({ water: 'tap' }),
    mediaSwap: () => ({ share: 0.5 }),
    trimPlants: () => ({ targetSize: 40 }),
    addPlant: () => ({ species: 'anubias' }),
    removePlant: ({ plants }) => ({ plantId: plants[0]?.id ?? 'none' }),
    addFish: () => ({ species: 'neon_tetra' }),
    removeFish: ({ fish }) => ({ fishId: fish[0]?.id ?? 'none' }),
    sellFry: () => ({}),
    addColony: () => ({ species: 'cherry_shrimp', count: 5 }),
    removeColony: () => ({ species: 'nerite', share: 0.5 }),
    removeBodies: () => ({}),
    setDevice: ({ equipment }) => ({ device: 'filter', settings: { type: equipment.filter.type === 'hob' ? 'canister' : 'hob' } }),
    cutPower: () => ({ device: 'heater', hours: 3 }),
    setRoom: ({ environment }) => ({ settings: { roomTemperature: environment.roomTemperature === 21 ? 22 : 21 } }),
    setTap: ({ environment }) => ({ settings: { tapKh: environment.tapKh === 3 ? 4 : 3 } }),
    placeHardscape: ({ tick: at }) => ({ item: { id: `wood-${at}`, type: 'driftwood' } }),
    liftHardscape: ({ equipment }) => ({ id: equipment.hardscape.items[0]?.id ?? 'none' }),
    resetHardscape: () => ({}),
    layBed: ({ equipment }) => ({ bed: equipment.substrate.type === 'gravel' ? 'aqua_soil' : 'gravel' }),
    setLogLimit: ({ logLimit }) => ({ limit: logLimit === null ? 500 : null }),
  };
  const TYPES = Object.keys(ACTS) as ActionType[];
  const asked = (state: SimulationState, type: ActionType): Action => ({ type, ...ACTS[type](state) }) as Action;
  const act = (state: SimulationState, type: ActionType): ActionResult => applyAction(state, asked(state, type));

  const ELEMENTS_HELD = ['carbon', ...NUTRIENTS] as const;
  type Content = Record<(typeof ELEMENTS_HELD)[number], number>;
  const contentOf = (value: (element: (typeof ELEMENTS_HELD)[number]) => number): Content => Object.fromEntries(ELEMENTS_HELD.map((each) => [each, value(each)])) as Content;

  /** What amounts of stocks come to of each element: of carbon only what is organic. */
  const contentIn = (amounts: readonly (readonly [StockKey, number | Organics])[]): Content =>
    contentOf((element) =>
      sum(
        amounts.map(([stock, amount]) => {
          if (typeof amount !== 'number') return element === 'carbon' ? amount.carbon : amount.nutrients[element];
          const { nutrient }: StockRecord = STOCKS[stock];
          return nutrient && nutrient.of === element ? amount / nutrient.per : 0;
        })
      )
    );
  const movedBy = (transfers: readonly Effect[]): Content => contentIn(transfers.map(({ resource, delta }) => [resource, delta]));
  const inStocks = (state: SimulationState): Content => contentIn(STOCK_KEYS.map((stock) => [stock, stockHeld(state, stock)]));
  function living(state: SimulationState): Content {
    const [animals, flora] = [livestockOrganics(state), floraContent(state)];
    return contentOf((element) => (element === 'carbon' ? animals.carbon + floraCarbon(state) : animals.nutrients[element] + flora[element]));
  }
  const total = (state: SimulationState): Content => contentOf((element) => (element === 'carbon' ? carbonInPools(state) : nutrientInPools(state, element)));

  /** Acts that stir matter from one place in the tank to another, and put none of their own in. */
  const STIRS: readonly ActionType[] = ['removePlant', 'liftHardscape', 'resetHardscape'];

  /** What crosses the glass with an act: what its transfers bring and take, and who goes in or comes out. A scrub carries nothing past it. */
  function crossing(type: ActionType, before: SimulationState, { state, transfers }: ActionResult): Content {
    const [moved, was, is] = [movedBy(transfers), living(before), living(state)];
    return contentOf((element) => (type === 'scrubAlgae' ? 0 : (STIRS.includes(type) ? 0 : moved[element]) + is[element] - was[element]));
  }

  /** The law of an act's books: the transfers it hands back come to what it changed, of every stock and of every element in them, always. */
  function balances(before: SimulationState, { state, transfers }: ActionResult): void {
    for (const stock of STOCK_KEYS) {
      const amounts = (held: number | Organics): number[] => (typeof held === 'number' ? [held] : [held.grams, held.carbon, ...Object.values(held.nutrients)]);
      const [was, is] = [before, state].map((tank) => amounts(stockHeld(tank, stock))) as [number[], number[]];
      const moves = transfers.filter(({ resource }) => resource === stock).map(({ delta }) => amounts(delta));
      was.forEach((held, i) => {
        const moved = sum(moves.map((each) => each[i]!));
        expect(Math.abs(is[i]! - held - moved), stock).toBeLessThanOrEqual(1e-12 * Math.max(1, Math.abs(held), Math.abs(is[i]!)));
      });
    }
    const [was, is, moved] = [inStocks(before), inStocks(state), movedBy(transfers)];
    for (const element of ELEMENTS_HELD) expect(Math.abs(is[element] - was[element] - moved[element]), element).toBeLessThanOrEqual(1e-12 * Math.max(was[element], is[element]));
  }

  it.each(TYPES)('%s moves every stock by the transfers it hands back, and by nothing else', (type) => {
    const before = full();
    const result = act(before, type);
    const parts: readonly ActionType[] = CAUSES.keeper;

    expect(result.outcome).toBe('done');
    expect(result.transfers.length > 0).toBe(parts.includes(type));
    for (const { cause, part } of result.transfers) expect([cause, part]).toEqual(['keeper', type]);
    balances(before, result);
  });

  it('a bed changed for one of as much mulm books the old make-up out and the new in', () => {
    const before = produce(full(), (draft) => {
      const { grams } = freshSubstrate('aqua_soil', draft.tank.capacity).organicReserve;
      draft.equipment.substrate = { ...freshSubstrate('gravel', draft.tank.capacity), organicReserve: portion(LEAN, grams) };
    });
    const result = act(before, 'layBed');
    const [was, is] = [before, result.state].map(({ equipment }) => equipment.substrate.organicReserve) as [Organics, Organics];

    expect(is.grams).toBeCloseTo(was.grams, 12);
    expect(is.nutrients.nitrate).not.toBeCloseTo(was.nutrients.nitrate, 0);
    expect(result.transfers.filter(({ resource }) => resource === 'mulm').map(({ delta }) => delta)).toEqual([scaleOrganics(was, -1), is]);
    balances(before, result);
  });

  it.each(['waterChange', 'topOff'] as const)('%s on a tap no keeper could set stops at the hottest water there is, its books the tank’s', (type) => {
    const { max } = STOCKS.temperature.bounds;
    const scalding = produce(full(), (draft) => {
      draft.resources.temperature = max - 1;
      draft.environment.tapWaterTemperature = 2 * max;
    });
    const result = actions.applyAction(scalding, asked(scalding, type));
    expect(result.faults).toEqual([expect.objectContaining({ resource: 'temperature', cause: 'keeper', part: type })]);
    expect(result.state.resources.temperature).toBe(max);
    balances(scalding, result);
  });

  it.each(TYPES)('%s changes what the tank holds of each element by what crosses its glass', (type) => {
    const before = full();
    const result = act(before, type);
    const [was, is, crossed] = [total(before), total(result.state), crossing(type, before, result)];
    for (const element of ELEMENTS_HELD) expect((is[element] - crossed[element]) / was[element], element).toBeCloseTo(1, 12);
  });

  it('leaves every nutrient on the books through weeks of hours with all of it done in between', () => {
    const CROSSES: readonly Cause[] = ['auto-feeder', 'auto-doser'];
    let state = full();
    const books = total(state);
    const done = new Set<ActionType>();
    const enter = (crossed: Content): void => {
      for (const n of NUTRIENTS) {
        books[n] += crossed[n];
        expect(total(state)[n] / books[n], n).toBeCloseTo(1, 10);
      }
    };
    for (let hour = 0; hour < 21 * 24; hour++) {
      const type = TYPES[hour % TYPES.length]!;
      const before = state;
      const result = act(before, type);
      state = result.state;
      if (result.outcome === 'done') {
        done.add(type);
        enter(crossing(type, before, result));
      }
      const { end, transfers } = runHour(state);
      state = end;
      enter(movedBy(transfers.filter(({ cause }) => CROSSES.includes(cause))));
    }
    expect([...done].sort()).toEqual([...TYPES].sort());
  });
});
