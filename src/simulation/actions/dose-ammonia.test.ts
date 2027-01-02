import { describe, it, expect } from 'vitest';
import { nonFinitePaths } from '../../leaves.js';
import { doseAmmonia } from './dose-ammonia.js';
import { createSimulation } from '../create-simulation.js';
import { getPpm } from '../tank/resources/index.js';

describe('doseAmmonia', () => {
  const state = createSimulation({ tankCapacity: 100 });

  it('raises total ammonia by the ppm asked for and moves nothing else in the water', () => {
    const { resources } = doseAmmonia(state, { type: 'doseAmmonia', ppm: 2 }).state;
    expect(getPpm(resources.ammonia, resources.water)).toBeCloseTo(2, 12);
    expect({ ...resources, ammonia: state.resources.ammonia }).toEqual(state.resources);
  });

  it('puts in none of a dose past any number, and hands all of it back', () => {
    const { state: after, transfers, faults } = doseAmmonia(state, { type: 'doseAmmonia', ppm: 1e308 });
    expect(after.resources).toEqual(state.resources);
    expect(transfers).toEqual([]);
    expect(faults).toEqual([{ resource: 'ammonia', past: Infinity, bound: null, cause: 'keeper', part: 'doseAmmonia' }]);
    expect(nonFinitePaths(after)).toEqual([]);
  });

  it('refuses a dose that is none, and a tank with no water', () => {
    for (const ppm of [0, -1, NaN]) expect(doseAmmonia(state, { type: 'doseAmmonia', ppm }).state).toBe(state);
    const drained = { ...state, resources: { ...state.resources, water: 0 } };
    expect(doseAmmonia(drained, { type: 'doseAmmonia', ppm: 2 }).state).toBe(drained);
  });
});
