import { describe, it, expect } from 'vitest';
import { DEFAULT_CONFIG, applyAction, createSimulation, freeAmmoniaPpm, getMassFromPpm } from '../simulation/index.js';
import { READINGS } from './index.js';

const config = DEFAULT_CONFIG;
const empty = createSimulation({ tankCapacity: 60 }, 1);
const stocked = applyAction(empty, { type: 'addFish', species: 'neon_tetra' }).state;

describe('a reading', () => {
  it('reads total ammonia and the free part of it apart, both by the litre', () => {
    const { water } = empty.resources;
    const fouled = { ...empty, resources: { ...empty.resources, ammonia: getMassFromPpm(2, water) } };
    expect(READINGS.tan.read(fouled)).toBeCloseTo(2, 10);
    expect(READINGS.nh3.read(fouled)).toBe(freeAmmoniaPpm(fouled.resources));
    expect(READINGS.nh3.read(fouled)).toBeLessThan(READINGS.tan.read(fouled));
  });

  it('counts fry among the fish', () => {
    const [mother] = stocked.fish;
    const fry = { ...mother!, id: 'fry', budget: { ...mother!.budget, structure: mother!.budget.structure / 1000, maturity: 0 } };
    const spawned = { ...stocked, fish: [...stocked.fish, fry] };
    expect([READINGS.fish.read(spawned), READINGS.fry.read(spawned)]).toEqual([2, 1]);
  });

  it('is null where the tank has nothing to read it off', () => {
    for (const id of ['plant_cond', 'cover', 'fish_health', 'cherry_shrimp_mass'] as const) {
      expect(READINGS[id].read(empty, config)).toBeNull();
    }
  });
});
