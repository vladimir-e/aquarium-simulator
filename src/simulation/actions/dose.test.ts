import { describe, it, expect } from 'vitest';
import { calculateDoseNutrients, canDose, dose, FERTILIZER_FORMULA, MAX_DOSE_ML } from './dose.js';
import { createSimulation } from '../create-simulation.js';
import { NUTRIENTS } from '../core/nutrients.js';
import { plantRecord } from '../tests/plant.js';

describe('calculateDoseNutrients', () => {
  it('is the dose times the formula', () => {
    const result = calculateDoseNutrients(2.5);
    for (const nutrient of NUTRIENTS) expect(result[nutrient]).toBe(2.5 * FERTILIZER_FORMULA[nutrient]);
  });
});

describe('canDose', () => {
  it('needs a plant in the tank', () => {
    const state = createSimulation({ tankCapacity: 40 });
    expect(canDose(state)).toBe(false);
    expect(
      canDose({
        ...state,
        plants: [plantRecord({ id: 'test', species: 'java_fern', size: 50 })],
      })
    ).toBe(true);
  });
});

describe('dose', () => {
  it('adds dose × formula to what the water already holds', () => {
    const base = createSimulation({ tankCapacity: 40 });
    const state = { ...base, resources: { ...base.resources, nitrate: 10, iron: 0.5 } };
    const result = dose(state, { type: 'dose', amountMl: 2 });

    for (const nutrient of NUTRIENTS) {
      expect(result.state.resources[nutrient]).toBeCloseTo(
        state.resources[nutrient] + 2 * FERTILIZER_FORMULA[nutrient],
        10
      );
    }
  });

  it('accepts the maximum dose', () => {
    const state = createSimulation({ tankCapacity: 40 });
    expect(dose(state, { type: 'dose', amountMl: MAX_DOSE_ML }).state.resources.nitrate).toBe(
      MAX_DOSE_ML * FERTILIZER_FORMULA.nitrate
    );
  });

  it.each<[number, string]>([
    [0, 'Cannot dose'],
    [-1, 'Cannot dose'],
    [0.05, 'Minimum dose'],
    [MAX_DOSE_ML + 10, 'Maximum dose'],
    [NaN, 'Dose amount must be a number'],
    [Infinity, 'Dose amount must be a number'],
    [-Infinity, 'Dose amount must be a number'],
  ])('refuses %d ml', (amountMl, message) => {
    const state = createSimulation({ tankCapacity: 40 });
    const result = dose(state, { type: 'dose', amountMl });

    expect(result.state).toBe(state);
    expect(result.message).toContain(message);
  });

  it('logs and reports the dose', () => {
    const state = createSimulation({ tankCapacity: 40 });
    const result = dose(state, { type: 'dose', amountMl: 2.5 });
    const log = result.state.logs.find((l) => l.source === 'user' && l.message.includes('Dosed'));

    expect(log!.severity).toBe('info');
    for (const token of ['2.5ml', 'NO3', 'PO4', 'K', 'Fe']) expect(log!.message).toContain(token);
    expect(result.message).toContain('2.5ml');
  });
});
