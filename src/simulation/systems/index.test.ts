import { describe, it, expect } from 'vitest';
import { produce } from 'immer';
import { createSimulation, type SimulationState } from '../state.js';
import { DEFAULT_CONFIG } from '../config/index.js';
import { applyEffects } from '../core/effects.js';
import { NO_ORGANICS, portion } from '../core/organics.js';
import { sum } from '../core/sum.js';
import { hourlyDraw, meanOfExp } from '../core/kinetics.js';
import type { Effect } from '../core/effects.js';
import { LEAN, ofFood } from '../tests/organics.js';
import { poolShares } from './decomposition.js';
import { calculateO2Saturation, exchangeGases, gasRelaxation } from './gas-exchange.js';
import { coreSystems, tierOxygen } from './index.js';

const config = DEFAULT_CONFIG;
const passive = coreSystems.filter((system) => system.tier === 'passive');

function fouled(food: number, oxygen: number): SimulationState {
  return produce(createSimulation({ tankCapacity: 100, substrate: { type: 'gravel' } }), (draft) => {
    draft.resources.flow = 0;
    draft.resources.aeration = 0;
    draft.resources.food = ofFood(food);
    draft.resources.waste = portion(LEAN, food);
    draft.resources.ammonia = 20 * draft.resources.water;
    draft.resources.nitrite = 5 * draft.resources.water;
    draft.resources.aob = 5000;
    draft.resources.nob = 5000;
    draft.resources.oxygen = oxygen;
  });
}

const consumed = (tank: SimulationState, oxygen: number): number =>
  sum(passive.map((system) => system.oxygenDraw?.(tank, oxygen, config) ?? 0));

/** The tier's effects on the oxygen its draws leave, closed by the air in either order. */
function tierEffects(tank: SimulationState, oxygen: number, airFirst = false): Effect[] {
  const effects = passive.flatMap((system) => system.update(tank, config, oxygen));
  const air = exchangeGases(tank, config, tank.resources, effects);
  return airFirst ? [...air, ...effects] : [...effects, ...air];
}

describe('tierOxygen', () => {
  it('leaves the water where the hour’s exchange, less the share of rot’s and both guilds’ draws the air does not give back, meets the stock', () => {
    const tank = fouled(5, 4);
    const oxygen = tierOxygen(tank, 'passive', config, tank.resources);
    const { rate, equilibrium } = gasRelaxation(tank, 'oxygen', config.gasExchange);
    const exchanged = tank.resources.oxygen + hourlyDraw(rate) * (equilibrium - tank.resources.oxygen);
    expect(oxygen).toBeLessThan(exchanged);
    expect(oxygen + meanOfExp(-rate) * consumed(tank, oxygen)).toBeCloseTo(exchanged, 9);
  });

  it('lands the water on the level its systems read, however hard they draw on it', () => {
    for (const food of [1, 20, 500]) {
      for (const start of [0.05, 1, 8]) {
        const tank = fouled(food, start);
        const oxygen = tierOxygen(tank, 'passive', config, tank.resources);
        const after = applyEffects(tank, tierEffects(tank, oxygen));
        expect(after.resources.oxygen).toBeCloseTo(oxygen, 6);
      }
    }
  });

  it('lands the water on the solve however near the bound it starts, the air’s trade netted against the draws', () => {
    for (const start of [8, 14, 18, 20]) {
      const tank = produce(createSimulation({ tankCapacity: 100 }), (draft) => {
        draft.resources.flow = 1000;
        draft.resources.aeration = 100;
        draft.resources.food = ofFood(100);
        draft.resources.oxygen = start;
      });
      const oxygen = tierOxygen(tank, 'passive', config, tank.resources);
      expect(oxygen).toBeGreaterThan(0);
      for (const airFirst of [false, true]) {
        const after = applyEffects(tank, tierEffects(tank, oxygen, airFirst));
        expect(after.resources.oxygen).toBeCloseTo(oxygen, 9);
      }
    }
  });

  it('holds a steady tank where it stands: where the air gives what the draws take, they read the level the water holds', () => {
    const tank = fouled(5, 0);
    const { rate, equilibrium } = gasRelaxation(tank, 'oxygen', config.gasExchange);
    let low = 0;
    let high = calculateO2Saturation(tank.resources.temperature, config.gasExchange);
    for (let step = 0; step < 100; step++) {
      const mid = (low + high) / 2;
      if (rate * (equilibrium - mid) > consumed(tank, mid)) low = mid;
      else high = mid;
    }
    const steady = produce(tank, (draft) => void (draft.resources.oxygen = low));
    expect(low).toBeGreaterThan(0);
    expect(tierOxygen(steady, 'passive', config, steady.resources)).toBeCloseTo(low, 9);
  });

  it('relaxes still water toward saturation at the air’s rate where nothing else draws', () => {
    const still = produce(createSimulation({ tankCapacity: 100 }), (draft) => {
      draft.resources.food = NO_ORGANICS;
      draft.resources.waste = NO_ORGANICS;
      draft.resources.aeration = 0;
      draft.resources.oxygen = 5;
    });
    const { rate, equilibrium } = gasRelaxation(still, 'oxygen', config.gasExchange);
    expect(tierOxygen(still, 'passive', config, still.resources)).toBeCloseTo(equilibrium + (5 - equilibrium) * Math.exp(-rate), 9);
  });

  it('counts what the hour’s earlier stages moved as arriving through the hour: oxygen just added has had less time to leave', () => {
    const tank = produce(createSimulation({ tankCapacity: 100 }), (draft) => {
      draft.resources.food = NO_ORGANICS;
      draft.resources.waste = NO_ORGANICS;
      draft.resources.oxygen = 14;
    });
    const standing = tierOxygen(tank, 'passive', config, tank.resources);
    const added = tierOxygen(tank, 'passive', config, { ...tank.resources, oxygen: 10 });
    const drawn = tierOxygen(tank, 'passive', config, { ...tank.resources, oxygen: 16 });
    expect(added).toBeGreaterThan(standing);
    expect(drawn).toBeLessThan(standing);
  });

  it('rots on what it could not get aerobically at the anaerobic share, more of it the harder the pools press on the oxygen', () => {
    const anaerobicPart = (tank: SimulationState): number => {
      const water = { temperature: tank.resources.temperature, oxygen: tierOxygen(tank, 'passive', config, tank.resources) };
      const shares = poolShares('food', water, tank);
      return shares.anaerobic / (shares.aerobic + shares.anaerobic);
    };
    expect(anaerobicPart(fouled(500, 8))).toBeGreaterThan(anaerobicPart(fouled(20, 8)));
    expect(anaerobicPart(fouled(20, 8))).toBeGreaterThan(anaerobicPart(fouled(1, 8)));
  });
});
