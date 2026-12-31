import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, applyAction, createSimulation, fishMass, fishParams, totalFishMass, wellFed, type FishSpecies, type SimulationState } from '../simulation/index.js';
import { dayRation, doChore, runForward } from './index.js';

const holding = (...species: FishSpecies[]): SimulationState =>
  species.reduce((state, each) => applyAction(state, { type: 'addFish', species: each, sex: 'male' }).state, createSimulation({ tankCapacity: 200, heater: { enabled: false } }, 1));

const weighed = (tank: SimulationState): number => dayRation(tank, DEFAULT_CONFIG);
const share = (tank: SimulationState): number => weighed(tank) / totalFishMass(tank.fish);
const at = (tank: SimulationState, temperature: number): SimulationState => ({ ...tank, resources: { ...tank.resources, temperature } });

describe('a day’s ration', () => {
  it('is a bigger share of a small fish than of a big one, though the big one eats more', () => {
    const [neon, angelfish] = [holding('neon_tetra'), holding('angelfish')];
    expect(share(neon)).toBeGreaterThan(share(angelfish));
    expect(weighed(neon)).toBeLessThan(weighed(angelfish));
  });

  it('is each fish’s own, added up', () => {
    const both = holding('neon_tetra', 'angelfish');
    expect(weighed(both)).toBeCloseTo(both.fish.reduce((grams, one) => grams + weighed({ ...both, fish: [one] }), 0), 12);
    expect(weighed({ ...both, fish: [] })).toBe(0);
  });

  it('is more in warmer water, where a fish takes up more', () => {
    const neon = holding('neon_tetra');
    expect(weighed(at(neon, 27))).toBeGreaterThan(1.2 * weighed(at(neon, 22)));
  });

  it('is weighed for the water the heater holds, not for the chill of a water change', () => {
    const heated = applyAction(
      createSimulation({ tankCapacity: 200, initialTemperature: 25, heater: { enabled: true, targetTemperature: 25 } }, 1),
      { type: 'addFish', species: 'neon_tetra' }
    ).state;
    expect(weighed(at(heated, 21))).toBe(weighed(heated));
    expect(weighed(at(heated, 27))).toBeGreaterThan(weighed(heated));
  });

  it.each(['neon_tetra', 'guppy', 'betta', 'corydoras', 'angelfish'] as const)('is eaten by a %s, which keeps its weight and its reserve on it', (species) => {
    const water = createSimulation(
      { tankCapacity: 200, initialTemperature: 26, roomTemperature: 26, filter: { enabled: true, type: 'canister' } },
      1
    );
    const tank = applyAction(water, { type: 'addFish', species, sex: 'male' }).state;
    const fed = runForward(tank, {
      keeper: { schedule: [{ every: 1, action: { type: 'feed', rations: 1 } }, { every: 3, action: { type: 'waterChange', amount: 0.5 } }, { every: 1, action: { type: 'topOff' } }] },
      config: DEFAULT_CONFIG,
      days: 60,
    }).state;
    expect(fishMass(fed.fish[0]!)).toBeGreaterThan(0.95 * fishMass(tank.fish[0]!));
    expect(wellFed(fed.fish[0]!.budget, fishParams(fed.fish[0]!))).toBeGreaterThan(0.8);
    expect(fed.resources.food.grams).toBeLessThan(dayRation(fed, DEFAULT_CONFIG) / 2);
  });

  it('is fed as many times over as the chore says', () => {
    const tank = holding('neon_tetra', 'corydoras');
    const fed = (rations: number): number => doChore(tank, { type: 'feed', rations }, DEFAULT_CONFIG).state.resources.food.grams;
    expect(fed(1)).toBeCloseTo(weighed(tank), 12);
    expect(fed(3)).toBeCloseTo(3 * fed(1), 12);
  });
});
