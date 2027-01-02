import { describe, it, expect, beforeEach } from 'vitest';
import { produce } from 'immer';
import { applyEffects, faultText, type Effect } from './effects.js';
import { sumOrganics, type Organics } from '../base/organics.js';
import { createSimulation } from '../create-simulation.js';
import type { SimulationState } from './state.js';
import { getDkh, getGhMass, getKhMass } from '../base/concentration.js';
import { BED_NUTRIENT_KEYS, stockHeld, STOCKS } from './resources/index.js';
import { ofFood, organicsCloseTo } from '../tests/organics.js';

describe('applyEffects', () => {
  let initialState: SimulationState;

  beforeEach(() => {
    initialState = createSimulation({
      tankCapacity: 100,
      initialTemperature: 25,
    });
  });

  it('returns same state when no effects provided', () => {
    const newState = applyEffects(initialState, []).state;

    expect(newState).toBe(initialState);
  });

  it('applies single temperature effect', () => {
    const effects: Effect[] = [
      { resource: 'temperature', delta: 2, cause: 'heater' },
    ];

    const newState = applyEffects(initialState, effects).state;

    expect(newState.resources.temperature).toBe(27);
  });

  it('applies several effects in one batch', () => {
    const effects: Effect[] = [
      { resource: 'temperature', delta: 2, cause: 'heater' },
      { resource: 'temperature', delta: -0.5, cause: 'temperature-drift' },
      { resource: 'water', delta: -1, cause: 'evaporation' },
    ];

    const newState = applyEffects(initialState, effects).state;

    expect(newState.resources.temperature).toBe(26.5);
    expect(newState.resources.water).toBe(99);
  });

  it('does not mutate original state', () => {
    const effects: Effect[] = [
      { resource: 'temperature', delta: 5, cause: 'heater' },
    ];

    const newState = applyEffects(initialState, effects).state;

    expect(initialState.resources.temperature).toBe(25);
    expect(newState.resources.temperature).toBe(30);
    expect(newState).not.toBe(initialState);
  });

  describe('a transfer past a bound of its stock', () => {
    const { min: coldest, max: warmest } = STOCKS.temperature.bounds;
    const past: [string, Effect, (state: SimulationState) => number, number, number][] = [
      ['over the warmest', { resource: 'temperature', delta: 100, cause: 'heater' }, ({ resources }): number => resources.temperature, warmest, 25 + 100 - warmest],
      ['under the coldest', { resource: 'temperature', delta: -100, cause: 'temperature-drift' }, ({ resources }): number => resources.temperature, coldest, 25 - 100 - coldest],
      ['over the brim', { resource: 'water', delta: 50, cause: 'ato' }, ({ resources }): number => resources.water, 100, 50],
      ['out of a dry tank', { resource: 'water', delta: -200, cause: 'evaporation' }, ({ resources }): number => resources.water, 0, -100],
      ['out of no iron', { resource: 'iron', delta: -3, cause: 'spores' }, ({ resources }): number => resources.iron, 0, -3],
      ['into no wood', { resource: 'tannins', delta: 5, cause: 'driftwood-acid' }, (state): number => stockHeld(state, 'tannins'), 0, 5],
    ];
    it.each(past)('%s stops there, books what landed and hands back the rest with its cause', (_, effect, read, bound, left) => {
      const { state, transfers, faults } = applyEffects(initialState, [effect]);
      const landed = (effect.delta as number) - left;
      expect(read(state)).toBe(bound);
      expect(transfers).toEqual(landed === 0 ? [] : [{ ...effect, delta: landed }]);
      expect(faults).toEqual([{ resource: effect.resource, cause: effect.cause, past: left, bound: left > 0 ? 'max' : 'min' }]);
    });

    it('is shared by all that took the stock there, in their proportion, whatever their order', () => {
      const tank = produce(initialState, (draft) => {
        draft.resources.nitrate = 4;
      });
      const effects: Effect[] = [
        { resource: 'nitrate', delta: -9, cause: 'uptake', part: 'plants' },
        { resource: 'nitrate', delta: 2, cause: 'auto-doser' },
        { resource: 'nitrate', delta: -3, cause: 'uptake', part: 'algae' },
      ];
      for (const batch of [effects, [...effects].reverse()]) {
        const { state, transfers, faults } = applyEffects(tank, batch);
        const landed = (part: string): unknown => transfers.find((move) => move.part === part)?.delta;
        const lost = (part: string): unknown => faults.find((fault) => fault.part === part)?.past;
        expect(state.resources.nitrate).toBe(0);
        expect([landed('plants'), landed('algae')]).toEqual([-4.5, -1.5]);
        expect([lost('plants'), lost('algae')]).toEqual([-4.5, -1.5]);
        expect(faults).toHaveLength(2);
      }
    });

    it('is held element by element in organic matter, and no content goes with the last of its weight unbooked', () => {
      const tank = produce(initialState, (draft) => {
        draft.resources.waste = ofFood(2);
      });
      const taken = { ...ofFood(-3), carbon: -ofFood(1).carbon };
      const { state, transfers, faults } = applyEffects(tank, [{ resource: 'waste', delta: taken, cause: 'airless-rot' }]);
      const { waste } = state.resources;
      expect(waste).toEqual(organicsCloseTo(sumOrganics(ofFood(2), ...transfers.map(({ delta }) => delta as Organics))));
      expect(waste.grams).toBe(0);
      expect(waste.carbon).toBeCloseTo(ofFood(1).carbon, 12);
      expect(faults.map(({ past: lost }) => (lost as Organics).grams)).toEqual([-1]);
      expect(faults.map(({ past: lost }) => Math.abs((lost as Organics).carbon))).toEqual([0]);
    });

    it.each([NaN, Infinity, -Infinity])('lands every other move of a stock asked for %s, and loses that one whole', (amount) => {
      const tank = produce(initialState, (draft) => {
        draft.resources.nitrate = 4;
        draft.resources.waste = ofFood(2);
      });
      const spoiled = { ...ofFood(1), carbon: amount };
      const { state, transfers, faults } = applyEffects(tank, [
        { resource: 'nitrate', delta: amount, cause: 'auto-doser' },
        { resource: 'nitrate', delta: -3, cause: 'uptake', part: 'plants' },
        { resource: 'waste', delta: spoiled, cause: 'plant-shedding' },
        { resource: 'waste', delta: ofFood(-1), cause: 'airless-rot' },
      ]);
      expect(state.resources).toEqual({ ...tank.resources, nitrate: 1, waste: organicsCloseTo(ofFood(1)) });
      expect(transfers).toEqual([
        { resource: 'nitrate', delta: -3, cause: 'uptake', part: 'plants' },
        { resource: 'waste', delta: ofFood(-1), cause: 'airless-rot' },
      ]);
      expect(faults).toEqual([
        { resource: 'nitrate', past: amount, bound: null, cause: 'auto-doser' },
        { resource: 'waste', past: spoiled, bound: null, cause: 'plant-shedding' },
      ]);
      expect(faultText(faults[0]!)).toBe('No finite amount of NO₃ asked for by auto-doser');
    });

    it('leaves a stock as it was where finite moves run together past any finite level', () => {
      const doubled: Effect[] = Array.from({ length: 2 }, () => ({ resource: 'nitrate', delta: 1e308, cause: 'auto-doser' }));
      const { state, transfers, faults } = applyEffects(initialState, [...doubled, { resource: 'nitrate', delta: -3, cause: 'uptake', part: 'plants' }]);
      expect(state.resources).toEqual(initialState.resources);
      expect(transfers).toEqual([]);
      expect(faults.map(({ past, bound }) => [past, bound])).toEqual([[1e308, null], [1e308, null], [-3, null]]);
      expect(faultText(faults[2]!)).toBe('No finite amount of NO₃ asked for by uptake (plants)');
    });

    it('moves a stock handed in past its bound no further out, and lets it back in', () => {
      const scalding = produce(initialState, (draft) => {
        draft.resources.temperature = 60;
      });
      const heated = applyEffects(scalding, [{ resource: 'temperature', delta: 1, cause: 'heater' }]);
      expect([heated.state.resources.temperature, heated.transfers, heated.faults.length]).toEqual([60, [], 1]);
      const cooled = applyEffects(scalding, [{ resource: 'temperature', delta: -1, cause: 'temperature-drift' }]);
      expect([cooled.state.resources.temperature, cooled.faults]).toEqual([59, []]);
    });

    it('is no fault where rounding alone put it there', () => {
      const tank = produce(initialState, (draft) => {
        draft.resources.nitrate = 2;
      });
      const { state, faults } = applyEffects(tank, [{ resource: 'nitrate', delta: -2 * (1 + 1e-15), cause: 'spores' }]);
      expect([state.resources.nitrate, faults]).toEqual([0, []]);
    });
  });

  describe('netting', () => {
    it('applies a batch that nets inside the bounds exactly, wherever one effect alone would cross a bound', () => {
      const tank = produce(initialState, (draft) => {
        draft.resources.oxygen = 15;
        draft.resources.nitrate = 0;
        draft.resources.water = 95;
        draft.resources.waste = ofFood(2);
      });
      const effects: Effect[] = [
        { resource: 'oxygen', delta: 10, cause: 'gas-exchange-o2' },
        { resource: 'oxygen', delta: -8, cause: 'airless-rot' },
        { resource: 'nitrate', delta: -5, cause: 'uptake', part: 'plants' },
        { resource: 'nitrate', delta: 8, cause: 'auto-doser' },
        { resource: 'water', delta: 10, cause: 'ato' },
        { resource: 'water', delta: -8, cause: 'evaporation' },
        { resource: 'waste', delta: ofFood(-5), cause: 'airless-rot' },
        { resource: 'waste', delta: ofFood(4), cause: 'plant-shedding' },
      ];

      for (const batch of [effects, [...effects].reverse()]) {
        const after = applyEffects(tank, batch).state;
        expect(after.resources.oxygen).toBe(17);
        expect(after.resources.nitrate).toBe(3);
        expect(after.resources.water).toBe(97);
        expect(after.resources.waste).toEqual(organicsCloseTo(ofFood(1)));
      }
    });
  });

  describe('nutrient resources', () => {
    it('keeps the bed’s stocks in the bed, apart from the water’s', () => {
      const stocks = [...BED_NUTRIENT_KEYS, 'bedHardness'] as const;
      const filled = applyEffects(initialState, stocks.map((resource, i): Effect => ({ resource, delta: i + 1, cause: 'keeper', part: 'rootTab' }))).state;

      expect(filled.equipment.substrate).toMatchObject({ nutrients: { nitrate: 1, phosphate: 2, potassium: 3, iron: 4 }, hardness: 5 });
      expect(stocks.map((stock) => stockHeld(filled, stock))).toEqual([1, 2, 3, 4, 5]);
      expect(filled.resources).toEqual(initialState.resources);
    });

    it('applies multiple nutrient effects together', () => {
      const effects: Effect[] = [
        { resource: 'nitrate', delta: 50, cause: 'auto-doser' },
        { resource: 'phosphate', delta: 5, cause: 'auto-doser' },
        { resource: 'potassium', delta: 40, cause: 'auto-doser' },
        { resource: 'iron', delta: 1, cause: 'auto-doser' },
      ];

      const newState = applyEffects(initialState, effects).state;

      expect(newState.resources.nitrate).toBe(50);
      expect(newState.resources.phosphate).toBe(5);
      expect(newState.resources.potassium).toBe(40);
      expect(newState.resources.iron).toBe(1);
    });
  });

  it('holds any mass a full tank can carry, however large and hard', () => {
    const tank = createSimulation({ tankCapacity: 10000, tapKh: 0, tapGh: 0 });
    const kh = getKhMass(30, 10000);
    const gh = getGhMass(30, 10000);

    const newState = applyEffects(tank, [
      { resource: 'kh', delta: kh, cause: 'calcite' },
      { resource: 'gh', delta: gh, cause: 'calcite' },
    ]).state;

    expect(newState.resources.kh).toBe(kh);
    expect(newState.resources.gh).toBe(gh);
    expect(getDkh(newState.resources.kh, newState.resources.water)).toBeCloseTo(30, 10);
  });
});
