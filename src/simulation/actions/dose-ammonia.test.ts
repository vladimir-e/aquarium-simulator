import { describe, it, expect } from 'vitest';
import { doseAmmonia } from './dose-ammonia.js';
import { createSimulation } from '../create-simulation.js';
import { getPpm } from '../resources/index.js';

describe('doseAmmonia', () => {
  const state = createSimulation({ tankCapacity: 100 });

  it('raises total ammonia by the ppm asked for and moves nothing else in the water', () => {
    const { resources } = doseAmmonia(state, { type: 'doseAmmonia', ppm: 2 }).state;
    expect(getPpm(resources.ammonia, resources.water)).toBeCloseTo(2, 12);
    expect({ ...resources, ammonia: state.resources.ammonia }).toEqual(state.resources);
  });

  it('refuses a dose that is none, and a tank with no water', () => {
    for (const ppm of [0, -1, NaN]) expect(doseAmmonia(state, { type: 'doseAmmonia', ppm }).state).toBe(state);
    const drained = { ...state, resources: { ...state.resources, water: 0 } };
    expect(doseAmmonia(drained, { type: 'doseAmmonia', ppm: 2 }).state).toBe(drained);
  });
});
