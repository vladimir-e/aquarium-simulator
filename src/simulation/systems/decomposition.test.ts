import { describe, it, expect } from 'vitest';
import { produce } from 'immer';
import { createSimulation, type Resources, type SimulationState } from '../state.js';
import { DEFAULT_CONFIG } from '../config/index.js';
import { decompositionDefaults, type DecompositionConfig } from '../config/decomposition.js';
import { mapPools, ORGANIC_POOLS, type OrganicPool } from '../resources/types.js';
import { C_TO_CO2_MASS_RATIO, C_TO_O2_MASS_RATIO, MW_N, MW_NH3, MW_NO3 } from '../core/chemistry.js';
import { WASTE_NUTRIENTS } from '../config/nutrients.js';
import { addOrganics, NO_ORGANICS, portion, scaleOrganics, type Organics } from '../core/organics.js';
import { sum } from '../core/sum.js';
import { applyEffects, organicPool, type Effect } from '../core/effects.js';
import { LEAN, ofFood, organicsCloseTo } from '../tests/organics.js';
import {
  decompose,
  decompositionSystem,
  poolShares,
  rotPace,
  rotRates,
  settlingRate,
  trappingRate,
  debrisOxygen,
  lostShare,
  type PoolShares,
} from './decomposition.js';
import { nitrogenCycleSystem } from './nitrogen-cycle.js';
import { REFERENCE_TEMPERATURE } from '../core/kinetics.js';

const config = decompositionDefaults;
const REF = REFERENCE_TEMPERATURE;

function graveled(change: (draft: SimulationState) => void = () => {}): SimulationState {
  return produce(createSimulation({ tankCapacity: 100, substrate: { type: 'gravel' } }), (draft) => {
    draft.resources.flow = 0;
    change(draft);
  });
}

const water = (temperature: number, oxygen: number): Pick<Resources, 'temperature' | 'oxygen'> => ({ temperature, oxygen });
const totalRate = (rates: { aerobic: number; anaerobic: number }): number => rates.aerobic + rates.anaerobic;

describe('rotPace', () => {
  it('is 1 at the reference temperature and climbs through tank range with no optimum', () => {
    expect(rotPace(REF)).toBe(1);
    const paces = [5, 15, 25, 35, 40].map(rotPace);
    expect(paces.every((pace, i) => i === 0 || pace > paces[i - 1])).toBe(true);
  });
});

describe('rotRates', () => {
  it('scales every pool’s rate by the one pace', () => {
    for (const pool of ORGANIC_POOLS) {
      expect(totalRate(rotRates(pool, water(REF + 10, 8)))).toBeCloseTo(totalRate(rotRates(pool, water(REF, 8))) * rotPace(REF + 10), 12);
    }
  });

  it('runs the aerobic path at half its rate at the half-saturation constant', () => {
    for (const pool of ORGANIC_POOLS) {
      expect(rotRates(pool, water(REF, config.oxygenHalfSaturation)).aerobic).toBeCloseTo(config.rate[pool] / 2, 12);
    }
  });

  it('hands the anaerobic path the share of the rate oxygen leaves, at anaerobicShare of the pace', () => {
    for (const oxygen of [0, 0.05, 0.2, 1, 8]) {
      const { aerobic, anaerobic } = rotRates('waste', water(REF, oxygen));
      const full = config.rate.waste;
      expect(aerobic / full + anaerobic / (full * config.anaerobicShare)).toBeCloseTo(1, 12);
    }
  });

  it('rots on in water with no oxygen, slower, and draws none of it', () => {
    const anoxic = rotRates('mulm', water(REF, 0));
    expect(anoxic.aerobic).toBe(0);
    expect(anoxic.anaerobic).toBeCloseTo(config.rate.mulm * config.anaerobicShare, 12);
    expect(totalRate(anoxic)).toBeLessThan(totalRate(rotRates('mulm', water(REF, 8))));
  });

  it('slows smoothly as the water empties, never jumping', () => {
    let previous = Infinity;
    for (const oxygen of [8, 4, 2, 1, 0.5, 0.2, 0.1, 0.01, 0]) {
      const rate = totalRate(rotRates('food', water(REF, oxygen)));
      expect(rate).toBeLessThan(previous);
      previous = rate;
    }
  });
});

describe('settlingRate', () => {
  const at = (flow: number): number =>
    settlingRate(
      graveled((draft) => {
        draft.resources.flow = flow;
      })
    );

  it('halves at settlingHalfTurnover turnovers an hour', () => {
    expect(at(0)).toBe(config.settlingRate);
    expect(at(400)).toBeLessThan(at(0));
    expect(at(100 * config.settlingHalfTurnover)).toBeCloseTo(at(0) / 2, 12);
  });

  it('settles nothing without a bed or without water', () => {
    expect(settlingRate(createSimulation({ tankCapacity: 100 }))).toBe(0);
    expect(
      settlingRate(
        graveled((draft) => {
          draft.resources.water = 0;
        })
      )
    ).toBe(0);
  });
});

describe('poolShares', () => {
  const tank = graveled();

  it('takes 1 − e^−Σk of a pool, split between the paths by their rates', () => {
    for (const pool of ORGANIC_POOLS) {
      const rates = rotRates(pool, tank.resources);
      const hangs = pool === 'food' || pool === 'waste';
      const settling = hangs ? settlingRate(tank) : 0;
      const trapping = hangs ? trappingRate(tank) : 0;
      const shares = poolShares(pool, tank.resources, tank);
      const total = rates.aerobic + rates.anaerobic + settling + trapping;
      const perRate = (1 - Math.exp(-total)) / total;
      expect(shares.aerobic).toBeCloseTo(rates.aerobic * perRate, 12);
      expect(shares.anaerobic).toBeCloseTo(rates.anaerobic * perRate, 12);
      expect(shares.settling).toBeCloseTo(settling * perRate, 12);
      expect(shares.trapping).toBeCloseTo(trapping * perRate, 12);
    }
  });

  it('never takes more than the pool, however fast its paths are set', () => {
    const fierce: DecompositionConfig = { ...config, rate: mapPools(() => 50), settlingRate: 50, trappedShare: 50 };
    for (const pool of ORGANIC_POOLS) {
      const shares = poolShares(pool, tank.resources, tank, fierce);
      expect(lostShare(shares)).toBeLessThanOrEqual(1);
    }
  });

  it('settles and strains out food and waste on one law, and leaves a body, the bed’s mulm and the filter’s debris where they lie', () => {
    const shares = (pool: OrganicPool): PoolShares => poolShares(pool, tank.resources, tank, { ...config, rate: mapPools(() => 0) });
    const settling = (pool: OrganicPool): number => shares(pool).settling;
    expect(shares('food').trapping).toBeGreaterThan(0);
    expect(shares('food')).toEqual(shares('waste'));
    expect(settling('food')).toBeGreaterThan(0);
    expect(settling('food')).toBe(settling('waste'));
    for (const pool of ['carrion', 'mulm', 'debris'] as const) expect(lostShare(shares(pool))).toBe(0);
  });
});

describe('decompose', () => {
  const shares = poolShares('waste', water(REF, 8), graveled());

  it('takes the pool pro-rata, so what rots and what settles keep its composition', () => {
    const pool = portion(LEAN, 3);
    const hour = decompose(pool, shares);
    expect(hour.rotted).toEqual(organicsCloseTo(portion(pool, hour.rotted.grams), 12));
    expect(hour.settled).toEqual(organicsCloseTo(portion(pool, hour.settled.grams), 12));
  });

  it('draws oxygen for the aerobic share alone', () => {
    const pool = portion(LEAN, 3);
    const hour = decompose(pool, shares);
    const carbon = pool.carbon * 1000;
    expect(hour.oxygen).toBeCloseTo(carbon * shares.aerobic * C_TO_O2_MASS_RATIO, 9);
  });

  it('rots on without drawing oxygen in anoxic water', () => {
    const anoxic = poolShares('waste', water(REF, 0), graveled());
    const hour = decompose(ofFood(1), anoxic);
    expect(hour.oxygen).toBe(0);
    expect(hour.rotted.carbon).toBeGreaterThan(0);
  });

  it('doubles with the pool', () => {
    const one = decompose(ofFood(1), shares);
    const two = decompose(ofFood(2), shares);
    expect(two.rotted).toEqual(organicsCloseTo(scaleOrganics(one.rotted, 2), 12));
    expect(two.oxygen).toBeCloseTo(2 * one.oxygen, 9);
  });
});

describe('the filter’s debris', () => {
  const loaded = (enabled: boolean, grams = 5): SimulationState =>
    produce(createSimulation({ tankCapacity: 100, filter: { enabled, type: 'canister' } }), (draft) => {
      draft.equipment.filter.debris = portion(LEAN, grams);
    });
  const hourOf = (state: SimulationState): SimulationState =>
    applyEffects(state, decompositionSystem.update(state, DEFAULT_CONFIG, state.resources.oxygen));

  it('sits in a little less oxygen than the water while it runs, less the more there is, and in none once it stops', () => {
    const [some, more] = [5, 50].map((grams) => debrisOxygen(loaded(true, grams), 8));
    expect(some).toBeLessThan(8);
    expect(more).toBeLessThan(some);
    expect(debrisOxygen(loaded(false), 8)).toBe(0);
  });

  it('gives what it rots to the water while it runs, and holds every mg of it stopped', () => {
    const running = hourOf(loaded(true));
    const stopped = hourOf(loaded(false));
    expect(running.resources.ammonia).toBeGreaterThan(0);
    expect(running.equipment.filter.septic.grams).toBeLessThan(1e-9);
    expect(stopped.resources.ammonia).toBe(0);
    expect(stopped.resources.oxygen).toBe(loaded(false).resources.oxygen);
    expect(addOrganics(stopped.equipment.filter.debris, stopped.equipment.filter.septic)).toEqual(organicsCloseTo(portion(LEAN, 5), 12));
    expect(stopped.equipment.filter.septic.grams).toBeGreaterThan(0);
  });

  it('lets go of what it held the hour it runs again', () => {
    let state = loaded(false);
    for (let hour = 0; hour < 96; hour++) state = hourOf(state);
    const held = state.equipment.filter.septic;
    const back = hourOf(produce(state, (draft) => void (draft.equipment.filter.enabled = true)));
    expect(back.resources.ammonia).toBeGreaterThan((held.nutrients.nitrate * MW_NH3) / MW_NO3);
    expect(back.equipment.filter.septic.grams).toBeLessThan(1e-9);
  });

  it('gathers more the faster the filter turns the tank over, and none in one switched off', () => {
    const trapping = (type: 'sponge' | 'canister', enabled = true): number =>
      trappingRate(createSimulation({ tankCapacity: 60, filter: { enabled, type } }));
    expect(trapping('canister')).toBeGreaterThan(trapping('sponge'));
    expect(trapping('sponge')).toBeGreaterThan(0);
    expect(trapping('canister', false)).toBe(0);
  });
});

describe('decompositionSystem', () => {
  const tank = graveled((draft) => {
    draft.resources.food = ofFood(2);
    draft.resources.waste = portion(LEAN, 3);
    draft.resources.carrion = portion(LEAN, 2);
    draft.equipment.substrate.organicReserve = addOrganics(draft.equipment.substrate.organicReserve, portion(LEAN, 1));
    draft.equipment.filter.debris = portion(LEAN, 4);
  });
  const effects = decompositionSystem.update(tank, DEFAULT_CONFIG, tank.resources.oxygen);
  const after = applyEffects(tank, effects);
  const pools = (state: SimulationState): Organics => addOrganics(state.equipment.filter.septic, ...ORGANIC_POOLS.map((pool) => organicPool(state, pool)));
  const total = (resource: Effect['resource']): number =>
    sum(effects.filter((effect) => effect.resource === resource).map((effect) => effect.delta as number));

  it('runs in the passive tier', () => {
    expect(decompositionSystem.tier).toBe('passive');
    expect(effects.every((effect) => effect.tier === 'passive')).toBe(true);
  });

  it('rots every pool', () => {
    for (const pool of ORGANIC_POOLS) {
      expect(effects.some((effect) => effect.resource === pool && typeof effect.delta !== 'number' && effect.delta.grams < 0)).toBe(true);
    }
  });

  it('sends the carbon it rots to the water as CO2, gram for gram', () => {
    const lost = pools(tank).carbon - pools(after).carbon;
    expect(lost).toBeGreaterThan(0);
    expect((total('co2') * tank.resources.water) / C_TO_CO2_MASS_RATIO / 1000).toBeCloseTo(lost, 12);
  });

  it('mints the nitrogen it rots as ammonia and hands the water every mineral', () => {
    const before = pools(tank).nutrients;
    const left = pools(after).nutrients;
    expect(total('ammonia') / MW_NH3).toBeCloseTo((before.nitrate - left.nitrate) / MW_NO3, 9);
    for (const n of WASTE_NUTRIENTS) expect(total(n)).toBeCloseTo(before[n] - left[n], 9);
  });

  it('returns KH on the ammonia it mints, so rot carried on to nitrate nets the 3.57 mg CaCO3 per mg N the wastewater texts quote', () => {
    const nitrifying = produce(tank, (draft) => {
      draft.resources.ammonia = 40;
      draft.resources.surfaceComammox = 100;
    });
    const nitrified = nitrogenCycleSystem.update(nitrifying, DEFAULT_CONFIG, nitrifying.resources.oxygen);
    const perNitrogen = (from: readonly Effect[], source: string): number => {
      const delta = (resource: 'kh' | 'ammonia'): number =>
        sum(from.filter((e) => e.resource === resource && e.source === source).map((e) => e.delta as number));
      return delta('kh') / Math.abs((delta('ammonia') * MW_N) / MW_NH3);
    };
    const returned = perNitrogen(effects, 'decomposition');

    expect(returned).toBeCloseTo(3.57, 2);
    expect(returned + perNitrogen(nitrified, 'nitrogen-cycle-aob')).toBeCloseTo(-3.57, 2);
  });

  it('settles food and waste into the bed', () => {
    const settled = effects.filter((effect) => effect.source === 'settling');
    expect(settled.length).toBeGreaterThan(0);
    expect(settled.every((effect) => effect.resource === 'mulm')).toBe(true);
  });

  it('moves nothing in a tank with no organics', () => {
    const empty = produce(createSimulation({ tankCapacity: 100 }), (draft) => {
      draft.resources.food = NO_ORGANICS;
      draft.resources.waste = NO_ORGANICS;
    });
    expect(decompositionSystem.update(empty, DEFAULT_CONFIG, empty.resources.oxygen)).toEqual([]);
  });
});
