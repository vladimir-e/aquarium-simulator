import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, applyAction, createSimulation, totalFishMass, type FishSpecies, type SimulationState } from '../simulation/index.js';
import { dayRation, doChore } from './index.js';

const holding = (...species: FishSpecies[]): SimulationState =>
  species.reduce((state, each) => applyAction(state, { type: 'addFish', species: each }).state, createSimulation({ tankCapacity: 200 }, 1));

const share = ({ fish }: SimulationState): number => dayRation(fish) / totalFishMass(fish);

describe('a day’s ration', () => {
  it('is a bigger share of a small fish than of a big one, though the big one eats more', () => {
    const [neon, angelfish] = [holding('neon_tetra'), holding('angelfish')];
    expect(share(neon)).toBeGreaterThan(share(angelfish));
    expect(dayRation(neon.fish)).toBeLessThan(dayRation(angelfish.fish));
  });

  it('is each fish’s own, added up', () => {
    const both = holding('neon_tetra', 'angelfish');
    expect(dayRation(both.fish)).toBeCloseTo(both.fish.reduce((grams, one) => grams + dayRation([one]), 0), 12);
    expect(dayRation([])).toBe(0);
  });

  it('is fed as many times over as the chore says', () => {
    const tank = holding('neon_tetra', 'corydoras');
    const fed = (rations: number): number => doChore(tank, { type: 'feed', rations }, DEFAULT_CONFIG).state.resources.food.grams;
    expect(fed(1)).toBeCloseTo(dayRation(tank.fish), 12);
    expect(fed(3)).toBeCloseTo(3 * fed(1), 12);
  });
});
