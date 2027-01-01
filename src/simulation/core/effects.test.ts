import { describe, it, expect, beforeEach } from 'vitest';
import { produce } from 'immer';
import { applyEffects, type Effect } from './effects.js';
import { createSimulation } from '../create-simulation.js';
import type { SimulationState } from '../state.js';
import { getDkh, getGhMass, getKhMass } from '../resources/helpers.js';
import { BED_NUTRIENT_KEYS, stockHeld } from '../resources/index.js';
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
    const newState = applyEffects(initialState, []);

    expect(newState).toBe(initialState);
  });

  it('applies single temperature effect', () => {
    const effects: Effect[] = [
      { resource: 'temperature', delta: 2, cause: 'heater' },
    ];

    const newState = applyEffects(initialState, effects);

    expect(newState.resources.temperature).toBe(27);
  });

  it('applies several effects in one batch', () => {
    const effects: Effect[] = [
      { resource: 'temperature', delta: 2, cause: 'heater' },
      { resource: 'temperature', delta: -0.5, cause: 'temperature-drift' },
      { resource: 'water', delta: -1, cause: 'evaporation' },
    ];

    const newState = applyEffects(initialState, effects);

    expect(newState.resources.temperature).toBe(26.5);
    expect(newState.resources.water).toBe(99);
  });

  it('does not mutate original state', () => {
    const effects: Effect[] = [
      { resource: 'temperature', delta: 5, cause: 'heater' },
    ];

    const newState = applyEffects(initialState, effects);

    expect(initialState.resources.temperature).toBe(25);
    expect(newState.resources.temperature).toBe(30);
    expect(newState).not.toBe(initialState);
  });

  describe('clamping', () => {
    it('clamps temperature to maximum of 50°C', () => {
      const effects: Effect[] = [
        { resource: 'temperature', delta: 100, cause: 'heater' },
      ];

      const newState = applyEffects(initialState, effects);

      expect(newState.resources.temperature).toBe(50);
    });

    it('clamps temperature to minimum of 0°C', () => {
      const effects: Effect[] = [
        { resource: 'temperature', delta: -100, cause: 'temperature-drift' },
      ];

      const newState = applyEffects(initialState, effects);

      expect(newState.resources.temperature).toBe(0);
    });

    it('clamps water level to maximum of tank capacity', () => {
      const effects: Effect[] = [
        { resource: 'water', delta: 50, cause: 'ato' },
      ];

      const newState = applyEffects(initialState, effects);

      expect(newState.resources.water).toBe(100);
    });

    it('clamps water level to minimum of 0', () => {
      const effects: Effect[] = [
        { resource: 'water', delta: -200, cause: 'evaporation' },
      ];

      const newState = applyEffects(initialState, effects);

      expect(newState.resources.water).toBe(0);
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
        const after = applyEffects(tank, batch);
        expect(after.resources.oxygen).toBe(17);
        expect(after.resources.nitrate).toBe(3);
        expect(after.resources.water).toBe(97);
        expect(after.resources.waste).toEqual(organicsCloseTo(ofFood(1)));
      }
    });
  });

  describe('nutrient resources', () => {
    it('clamps nutrients to minimum of 0', () => {
      const effects: Effect[] = [
        { resource: 'phosphate', delta: -100, cause: 'spores' },
        { resource: 'potassium', delta: -100, cause: 'spores' },
        { resource: 'iron', delta: -100, cause: 'spores' },
      ];

      const newState = applyEffects(initialState, effects);

      expect(newState.resources.phosphate).toBe(0);
      expect(newState.resources.potassium).toBe(0);
      expect(newState.resources.iron).toBe(0);
    });

    it('keeps the bed’s stocks in the bed, apart from the water’s', () => {
      const stocks = [...BED_NUTRIENT_KEYS, 'bedHardness'] as const;
      const filled = applyEffects(initialState, stocks.map((resource, i): Effect => ({ resource, delta: i + 1, cause: 'keeper', part: 'rootTab' })));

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

      const newState = applyEffects(initialState, effects);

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
    ]);

    expect(newState.resources.kh).toBe(kh);
    expect(newState.resources.gh).toBe(gh);
    expect(getDkh(newState.resources.kh, newState.resources.water)).toBeCloseTo(30, 10);
  });
});
