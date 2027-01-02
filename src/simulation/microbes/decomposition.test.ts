import { describe, it, expect } from 'vitest';
import { produce } from 'immer';
import { createSimulation } from '../create-simulation.js';
import type { SimulationState } from '../tank/state.js';
import { WASTE_NUTRIENTS } from '../base/nutrients.js';
import { ORGANIC_POOLS, stockHeld, type OrganicPool } from '../tank/resources/index.js';
import { C_TO_CO2_MASS_RATIO, C_TO_O2_MASS_RATIO, MW_N, MW_NH3, MW_NO3 } from '../base/chemistry.js';
import { addOrganics, NO_ORGANICS, portion, scaleOrganics, type Organics } from '../base/organics.js';
import { sum } from '../base/sum.js';
import type { Cause } from '../tank/causes.js';
import type { Effect } from '../tank/effects.js';
import { deltaOf, movedBy } from '../tests/effects.js';
import { awaitsAir } from '../water/gas-exchange.js';
import { LEAN, ofFood, organicsCloseTo } from '../tests/organics.js';
import {
  decompose,
  decomposePools,
  decomposition,
  poolShares,
  rotPace,
  rotRates,
  settlingRate,
  trappingRate,
  flushedShare,
  owedPaid,
  lostShare,
  ROT_OXYGEN_HALF_SATURATION,
  ROT_RATE,
  ANAEROBIC_SHARE,
  SETTLING_RATE,
  SETTLING_HALF_TURNOVER,
  filterFlush,
  debrisBreath,
  openRot,
  rotIn,
} from './decomposition.js';
import { nitrifyTank } from './index.js';
import { oxidation } from './nitrogen-cycle.js';
import { nitrify, quartersIn } from '../tests/nitrifiers.js';
import { microbesHour } from '../tests/microbes.js';
import { applyAction, type Action } from '../actions/index.js';
import { FILTER_TYPES, filterFlow } from '../equipment/filter.js';
import { colonised } from '../tests/stocking.js';
import { REFERENCE_TEMPERATURE } from '../base/kinetics.js';
import { tankConditions } from '../hour/conditions.js';
import { runHour } from '../hour/tick.js';
const REF = REFERENCE_TEMPERATURE;

/** Water nothing stirs. */
const STILL = { flow: 0 };

function graveled(change: (draft: SimulationState) => void = () => {}): SimulationState {
  return produce(createSimulation({ tankCapacity: 100, substrate: { type: 'gravel' } }), change);
}

const flowIn = ({ equipment, tank }: SimulationState): number => filterFlow(equipment.filter, tank.capacity);
const trappingIn = (state: SimulationState): number => trappingRate(state.resources.water, flowIn(state));
const flushedIn = (state: SimulationState): number => flushedShare(state.equipment.filter.type, flowIn(state));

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
      expect(totalRate(rotRates(pool, rotPace(REF + 10), 8))).toBeCloseTo(totalRate(rotRates(pool, rotPace(REF), 8)) * rotPace(REF + 10), 12);
    }
  });

  it('runs the aerobic path at half its rate at the half-saturation constant', () => {
    for (const pool of ORGANIC_POOLS) {
      expect(rotRates(pool, rotPace(REF), ROT_OXYGEN_HALF_SATURATION).aerobic).toBeCloseTo(ROT_RATE[pool] / 2, 12);
    }
  });

  it('hands the anaerobic path the share of the rate oxygen leaves, at anaerobicShare of the pace', () => {
    for (const oxygen of [0, 0.05, 0.2, 1, 8]) {
      const { aerobic, anaerobic } = rotRates('waste', rotPace(REF), oxygen);
      const full = ROT_RATE.waste;
      expect(aerobic / full + anaerobic / (full * ANAEROBIC_SHARE)).toBeCloseTo(1, 12);
    }
  });

  it('rots on in water with no oxygen, slower, and draws none of it', () => {
    const anoxic = rotRates('mulm', rotPace(REF), 0);
    expect(anoxic.aerobic).toBe(0);
    expect(anoxic.anaerobic).toBeCloseTo(ROT_RATE.mulm * ANAEROBIC_SHARE, 12);
    expect(totalRate(anoxic)).toBeLessThan(totalRate(rotRates('mulm', rotPace(REF), 8)));
  });

  it('slows smoothly as the water empties, never jumping', () => {
    let previous = Infinity;
    for (const oxygen of [8, 4, 2, 1, 0.5, 0.2, 0.1, 0.01, 0]) {
      const rate = totalRate(rotRates('food', rotPace(REF), oxygen));
      expect(rate).toBeLessThan(previous);
      previous = rate;
    }
  });
});

describe('settlingRate', () => {
  const at = (flow: number): number =>
    settlingRate(graveled(), flow);

  it('halves at settlingHalfTurnover turnovers an hour', () => {
    expect(at(0)).toBe(SETTLING_RATE);
    expect(at(400)).toBeLessThan(at(0));
    expect(at(100 * SETTLING_HALF_TURNOVER)).toBeCloseTo(at(0) / 2, 12);
  });

  it('settles nothing without a bed or without water', () => {
    expect(settlingRate(createSimulation({ tankCapacity: 100 }), 0)).toBe(0);
    expect(
      settlingRate(
        graveled((draft) => {
          draft.resources.water = 0;
        }),
        0
      )
    ).toBe(0);
  });
});

describe('poolShares', () => {
  const tank = graveled();

  it('takes 1 − e^−Σk of a pool, split between the paths by their rates', () => {
    for (const pool of ORGANIC_POOLS) {
      const rates = rotRates(pool, rotPace(tank.resources.temperature), tank.resources.oxygen);
      const hangs = pool === 'food' || pool === 'waste';
      const settling = hangs ? settlingRate(tank, STILL.flow) : 0;
      const trapping = hangs ? trappingIn(tank) : 0;
      const shares = poolShares(pool, tank, STILL, tank.resources.oxygen);
      const total = rates.aerobic + rates.anaerobic + settling + trapping;
      const perRate = (1 - Math.exp(-total)) / total;
      expect(shares.aerobic).toBeCloseTo(rates.aerobic * perRate, 12);
      expect(shares.anaerobic).toBeCloseTo(rates.anaerobic * perRate, 12);
      expect(shares.settling).toBeCloseTo(settling * perRate, 12);
      expect(shares.trapping).toBeCloseTo(trapping * perRate, 12);
    }
  });

  it('never takes more than the pool, however warm the water', () => {
    const boiling = graveled(({ resources }) => void (resources.temperature = 150));
    for (const pool of ORGANIC_POOLS) {
      const shares = poolShares(pool, boiling, STILL, boiling.resources.oxygen);
      expect(lostShare(shares)).toBeLessThanOrEqual(1);
    }
  });

  it('settles and strains out food and waste on one law, and leaves a body, the bed’s mulm and the filter’s debris where they lie', () => {
    const paths = (pool: OrganicPool): [number, number] => {
      const { aerobic, settling, trapping } = poolShares(pool, tank, STILL, tank.resources.oxygen);
      const perRate = aerobic / rotRates(pool, rotPace(tank.resources.temperature), tank.resources.oxygen).aerobic;
      return [settling / perRate, trapping / perRate];
    };
    for (const pool of ['food', 'waste'] as const) {
      const [settling, trapping] = paths(pool);
      expect(settling).toBeCloseTo(settlingRate(tank, STILL.flow), 12);
      expect(trapping).toBeCloseTo(trappingIn(tank), 12);
      expect(settling).toBeGreaterThan(0);
      expect(trapping).toBeGreaterThan(0);
    }
    for (const pool of ['carrion', 'mulm', 'debris'] as const) expect(paths(pool)).toEqual([0, 0]);
  });
});

describe('decompose', () => {
  const tank = graveled(({ resources }) => void (resources.temperature = REF));
  const shares = poolShares('waste', tank, STILL, 8);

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
    const anoxic = poolShares('waste', tank, STILL, 0);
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
    movedBy(state, microbesHour(state));

  it('sits in a little less oxygen than the water while it runs, less the more there is, and in none once it stops', () => {
    const inside = (state: SimulationState): number => nitrifyTank(state, tankConditions(state), 8).inside.media;
    const [some, more] = [5, 50].map((grams) => inside(loaded(true, grams)));
    expect(some).toBeLessThan(8);
    expect(more).toBeLessThan(some);
    expect(inside(loaded(false))).toBe(0);
  });

  it('shares the oxygen the flow brings with the colony on the media, which works the less for it', () => {
    const sponge = (grams: number): SimulationState =>
      produce(colonised(createSimulation({ tankCapacity: 100, filter: { enabled: true, type: 'sponge' } }), 1), (draft) => {
        draft.equipment.filter.debris = portion(LEAN, grams);
        draft.resources.ammonia = 200;
        draft.resources.nitrite = 200;
      });
    for (const oxygen of [0.1, 1, 8]) {
      const tank = sponge(20);
      const conditions = tankConditions(tank);
      const quartered = quartersIn(tank, conditions);
      const alone = { ...tank.resources, surfaceNitrosomonas: 0, surfaceComammox: 0, surfaceNob: 0, bedNitrosomonas: 0, bedComammox: 0, bedNob: 0 };
      const rot = rotIn(openRot(tank, conditions), tank);
      const beside = (rotting?: (inside: number) => number): ReturnType<typeof nitrify> =>
        nitrify({ ...tank.resources, ph: 7.5 }, alone, quartered, oxygen, rotting);
      const hour = beside(debrisBreath(rot, tank.equipment.filter.debris));
      const breathed = decomposePools(rot, tank, oxygen, hour.inside.media).debris.oxygen;
      const drawn = breathed + sum(Object.values(hour.taken.media.breathed));
      expect(breathed).toBeGreaterThan(0);
      expect(drawn).toBeLessThanOrEqual(quartered.media.flow * oxygen * (1 + 1e-9));
      expect(drawn / (quartered.media.flow * (oxygen - hour.inside.media))).toBeCloseTo(1, 6);
      expect(hour.ammoniaConsumed).toBeLessThan(beside().ammoniaConsumed);
    }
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

  it('rots airless in a stopped filter on credit, and the water pays it all once it runs again', () => {
    let state = loaded(false);
    for (let hour = 0; hour < 96; hour++) state = hourOf(state);
    expect(state.resources.oxygenOwed).toBe(0);
    const debt = state.equipment.filter.septic.carbon * 1000 * C_TO_O2_MASS_RATIO;
    const back = hourOf(
      produce(state, (draft) => {
        draft.equipment.filter = { ...draft.equipment.filter, enabled: true, debris: NO_ORGANICS };
        draft.resources.oxygen = 8;
      })
    );
    expect(back.resources.oxygenOwed).toBeCloseTo(debt, 9);

    let paying = back;
    let drawn = 0;
    for (let hour = 0; hour < 24 * 60; hour++) {
      const effects = decomposition(rotIn(openRot(paying, tankConditions(paying)), paying), paying, 8, 8);
      drawn -= sum(effects.filter(({ resource }) => resource === 'oxygen').map((effect) => effect.delta as number)) * paying.resources.water;
      paying = movedBy(paying, effects);
    }
    expect(paying.resources.oxygenOwed).toBeLessThan(1e-6 * debt);
    expect(drawn / debt).toBeCloseTo(1, 6);
  });

  it('owes nothing for what rots in air, in any filter, however slowly it flushes', () => {
    const shares = { aerobic: 0.1, anaerobic: 0, settling: 0, trapping: 0 };
    for (const type of FILTER_TYPES) {
      const state = createSimulation({ tankCapacity: 1, filter: { enabled: true, type } });
      expect(flushedIn(state)).toBeGreaterThan(0);
      const { flushed, held, owed } = filterFlush(NO_ORGANICS, flushedIn(state), { met: portion(LEAN, 200), shares });
      expect(flushed.grams).toBeCloseTo(20, 12);
      expect(held.grams).toBe(0);
      expect(owed).toBe(0);
    }
    expect(flushedIn(createSimulation({ tankCapacity: 1, filter: { enabled: true, type: 'sump' } }))).toBeLessThan(0.9);
  });

  it('accounts for every mg airless rot owes in a clogged filter, through a stop, a restart, a water change and a rinse', () => {
    const debt = ({ resources, equipment }: SimulationState): number =>
      resources.oxygenOwed + equipment.filter.septic.carbon * 1000 * C_TO_O2_MASS_RATIO;
    let state = produce(createSimulation({ tankCapacity: 10, filter: { enabled: true, type: 'sponge' } }), (draft) => {
      draft.equipment.filter.debris = portion(LEAN, 80);
    });
    expect(flushedIn(state)).toBeLessThan(0.75);
    let [accrued, paid, removed] = [0, 0, 0];
    const live = (hours: number, oxygen: number): void => {
      for (let hour = 0; hour < hours; hour++) {
        const conditions = tankConditions(state);
        const inFilter = nitrifyTank(state, conditions, oxygen).inside.media;
        accrued += sum(Object.values(decomposePools(rotIn(openRot(state, conditions), state), state, oxygen, inFilter)).map(({ owed }) => owed));
        paid += owedPaid(state.resources.oxygenOwed, rotPace(state.resources.temperature), oxygen);
        state = movedBy(state, microbesHour(state, oxygen).filter((effect) => !awaitsAir(effect)));
      }
    };
    const act = (action: Action): void => {
      const before = debt(state);
      state = applyAction(state, action).state;
      removed += before - debt(state);
    };
    const running = (enabled: boolean): void => {
      state = produce(state, (draft) => void (draft.equipment.filter.enabled = enabled));
    };
    const closes = (): void => expect((paid + removed + debt(state)) / accrued).toBeCloseTo(1, 10);

    live(24, 2);
    closes();
    running(false);
    live(48, 2);
    expect(state.equipment.filter.septic.grams).toBeGreaterThan(0);
    closes();
    running(true);
    live(3, 2);
    act({ type: 'waterChange', amount: 0.5 });
    expect(removed).toBeGreaterThan(0);
    closes();
    running(false);
    live(24, 2);
    const diluted = removed;
    act({ type: 'filterClean', water: 'tank' });
    expect(removed).toBeGreaterThan(diluted);
    running(true);
    live(24, 2);
    expect(paid).toBeGreaterThan(0);
    closes();
  });

  it('gathers more the faster the filter turns the tank over, and none in one switched off', () => {
    const trapping = (type: 'sponge' | 'canister', enabled = true): number =>
      trappingIn(createSimulation({ tankCapacity: 60, filter: { enabled, type } }));
    expect(trapping('canister')).toBeGreaterThan(trapping('sponge'));
    expect(trapping('sponge')).toBeGreaterThan(0);
    expect(trapping('canister', false)).toBe(0);
  });
});

describe('decomposition', () => {
  const tank = graveled((draft) => {
    draft.resources.food = ofFood(2);
    draft.resources.waste = portion(LEAN, 3);
    draft.resources.carrion = portion(LEAN, 2);
    draft.equipment.substrate.organicReserve = addOrganics(draft.equipment.substrate.organicReserve, portion(LEAN, 1));
    draft.equipment.filter.debris = portion(LEAN, 4);
  });
  const effects = decomposition(rotIn(openRot(tank, STILL), tank), tank, tank.resources.oxygen, tank.resources.oxygen);
  const after = movedBy(tank, effects);
  const pools = (state: SimulationState): Organics => addOrganics(state.equipment.filter.septic, ...ORGANIC_POOLS.map((pool) => stockHeld(state, pool)));
  const total = (resource: Effect['resource']): number =>
    sum(effects.filter((effect) => effect.resource === resource).map((effect) => effect.delta as number));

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

  it('takes or owes the oxygen of every gram of carbon it rots, whatever air it has', () => {
    for (const oxygen of [0, 0.2, 8]) {
      const hour = decomposition(rotIn(openRot(tank, STILL), tank), tank, oxygen, oxygen);
      const moved = (resource: 'oxygen' | 'oxygenOwed' | 'co2'): number =>
        sum(hour.filter((effect) => effect.resource === resource).map((effect) => effect.delta as number));
      const { water: litres } = tank.resources;
      expect(moved('oxygenOwed') - moved('oxygen') * litres).toBeCloseTo((moved('co2') * litres * C_TO_O2_MASS_RATIO) / C_TO_CO2_MASS_RATIO, 9);
    }
  });

  it('pays what is owed only on the oxygen there is, faster the more of it, and never more than is owed', () => {
    const paid = [0, 0.2, 8].map((oxygen) => owedPaid(100, rotPace(REF), oxygen));
    expect(paid[0]).toBe(0);
    expect(paid[1]).toBeGreaterThan(0);
    expect(paid[2]).toBeGreaterThan(paid[1]);
    expect(owedPaid(100, rotPace(150), 8)).toBeLessThanOrEqual(100);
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
    const nitrified = oxidation(nitrifyTank(nitrifying, tankConditions(nitrifying), nitrifying.resources.oxygen), nitrifying.resources.water);
    const perNitrogen = (from: readonly Effect[], cause: Cause): number => {
      const delta = (resource: 'kh' | 'ammonia'): number =>
        sum(from.filter((e) => e.resource === resource && e.cause === cause).map((e) => e.delta as number));
      return delta('kh') / Math.abs((delta('ammonia') * MW_N) / MW_NH3);
    };
    const returned = perNitrogen(effects, 'decomposition');

    expect(returned).toBeCloseTo(3.57, 2);
    expect(returned + perNitrogen(nitrified, 'nitrogen-cycle-aob')).toBeCloseTo(-3.57, 2);
  });

  it('settles food and waste into the bed', () => {
    const settled = effects.filter((effect) => effect.cause === 'settling');
    const grams = (pool: Effect['resource']): number => sum(settled.filter((effect) => effect.resource === pool).map(deltaOf));
    expect(grams('food')).toBeLessThan(0);
    expect(grams('waste')).toBeLessThan(0);
    expect(grams('mulm')).toBeCloseTo(-grams('food') - grams('waste'), 12);
  });

  it('rots matter of no weight away by what it holds, every mg of its oxygen paid', () => {
    const weightless = { ...NO_ORGANICS, carbon: 1 };
    let state = graveled((draft) => {
      draft.resources.food = NO_ORGANICS;
      draft.resources.waste = weightless;
      draft.equipment.filter.debris = weightless;
    });
    const carbon = (): number => sum([...ORGANIC_POOLS.map((pool) => stockHeld(state, pool)), state.equipment.filter.septic].map((held) => held.carbon));
    const before = carbon();
    let burned = 0;
    for (let hour = 0; hour < 200 * 24; hour++) {
      const { end, transfers, faults } = runHour(state);
      expect(faults).toEqual([]);
      burned += sum(transfers.filter(({ resource, cause }) => resource === 'co2' && cause === 'decomposition').map(deltaOf)) * end.resources.water;
      state = end;
    }
    expect(before).toBeGreaterThanOrEqual(2);
    expect(carbon()).toBeLessThan(1e-3 * before);
    expect(state.resources.oxygenOwed).toBeLessThan(1e-3);
    expect(burned / C_TO_CO2_MASS_RATIO / 1000 / before).toBeCloseTo(1, 2);
  });

  it('moves nothing in a tank with no organics', () => {
    const empty = produce(createSimulation({ tankCapacity: 100 }), (draft) => {
      draft.resources.food = NO_ORGANICS;
      draft.resources.waste = NO_ORGANICS;
    });
    expect(decomposition(rotIn(openRot(empty, STILL), empty), empty, empty.resources.oxygen, empty.resources.oxygen)).toEqual([]);
  });
});
