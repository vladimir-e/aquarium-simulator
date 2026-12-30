import { describe, it, expect } from 'vitest';
import { produce } from 'immer';
import { createSimulation, type SimulationState } from '../state.js';
import { DEFAULT_CONFIG } from '../config/index.js';
import { applyEffects } from '../core/effects.js';
import { portion } from '../core/organics.js';
import { sum } from '../core/sum.js';
import { LEAN, ofFood } from '../tests/organics.js';
import { poolShares } from './decomposition.js';
import { coreSystems, tierOxygen } from './index.js';

const config = DEFAULT_CONFIG;
const passive = coreSystems.filter((system) => system.tier === 'passive');

function fouled(food: number, oxygen: number): SimulationState {
  return produce(createSimulation({ tankCapacity: 100, substrate: { type: 'gravel' } }), (draft) => {
    draft.resources.flow = 0;
    draft.resources.food = ofFood(food);
    draft.resources.waste = portion(LEAN, food);
    draft.resources.ammonia = 20 * draft.resources.water;
    draft.resources.nitrite = 5 * draft.resources.water;
    draft.resources.surfaceAob = 5000;
    draft.resources.surfaceNob = 5000;
    draft.resources.oxygen = oxygen;
  });
}

const drawn = (tank: SimulationState, oxygen: number): number =>
  sum(passive.map((system) => system.oxygenDraw?.(tank, config)(oxygen) ?? 0));

describe('tierOxygen', () => {
  it('leaves the water where what rot and both guilds draw at that level meets the stock', () => {
    const tank = fouled(5, 4);
    const oxygen = tierOxygen(tank, 'passive', config);
    expect(oxygen).toBeLessThan(tank.resources.oxygen);
    expect(oxygen + drawn(tank, oxygen)).toBeCloseTo(tank.resources.oxygen, 9);
  });

  it('lands the water on the level its systems read, however hard they draw on it', () => {
    for (const food of [1, 20, 500]) {
      for (const start of [0.05, 1, 8]) {
        const tank = fouled(food, start);
        const oxygen = tierOxygen(tank, 'passive', config);
        const after = applyEffects(tank, passive.flatMap((system) => system.update(tank, config, oxygen)));
        expect(after.resources.oxygen).toBeCloseTo(tank.resources.oxygen - drawn(tank, oxygen), 12);
        expect(after.resources.oxygen).toBeGreaterThanOrEqual(oxygen - 1e-12);
        expect(after.resources.oxygen).toBeCloseTo(oxygen, 6);
      }
    }
  });

  it('leaves the water alone where nothing draws', () => {
    const bare = produce(createSimulation({ tankCapacity: 100 }), (draft) => void (draft.resources.oxygen = 5));
    expect(tierOxygen(bare, 'passive', config)).toBeCloseTo(5, 9);
  });

  it('rots on what it could not get aerobically at the anaerobic share, more of it the harder the pools press on the oxygen', () => {
    const anaerobicPart = (tank: SimulationState): number => {
      const water = { temperature: tank.resources.temperature, oxygen: tierOxygen(tank, 'passive', config) };
      const shares = poolShares('food', water, tank);
      return shares.anaerobic / (shares.aerobic + shares.anaerobic);
    };
    expect(anaerobicPart(fouled(500, 8))).toBeGreaterThan(anaerobicPart(fouled(20, 8)));
    expect(anaerobicPart(fouled(20, 8))).toBeGreaterThan(anaerobicPart(fouled(1, 8)));
  });
});
