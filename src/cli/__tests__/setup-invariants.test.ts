import { beforeAll, describe, it, expect } from 'vitest';
import type { SimulationState } from '../../simulation/state.js';
import { DEFAULT_CONFIG } from '../../simulation/config/index.js';
import { fishParams, fishSize, frySize } from '../../simulation/systems/fish-body.js';
import { mature } from '../../simulation/systems/deb.js';
import { BREEDING_TANK_MS } from '../../simulation/tests/breeding-tank.js';
import { nonFinitePaths } from '../../simulation/tests/leaves.js';
import { runForward } from '../../keeper/index.js';
import { fish, ration } from '../../presets/authoring.js';
import { SETUPS, keeperOf, openTank, type Setup } from '../scenarios/setups.js';

function keep(setup: Setup, days: number): SimulationState {
  const { state } = openTank(setup, DEFAULT_CONFIG);
  return runForward(state, { keeper: keeperOf(setup, state), config: DEFAULT_CONFIG, days }).state;
}

describe('a guppy stocked as a fry, among the fish that hunt her', () => {
  const DAYS = 180;
  const FRY_RATION = 0.1;
  const sizes: number[] = [];
  const grown: boolean[] = [];
  let firstBrood = -1;
  beforeAll(() => {
    const nano = SETUPS.find((candidate) => candidate.name === 'nano')!;
    const { recipe } = nano;
    const setup: Setup = {
      ...nano,
      recipe: {
        ...recipe,
        life: [
          ...recipe.life.filter(({ action }) => action.type !== 'addFish'),
          ...fish(recipe.age, 'guppy', 1, { sex: 'female', size: frySize('guppy') }),
          ...fish(recipe.age, 'guppy', 1, { sex: 'male' }),
        ],
      },
      keeper: {
        schedule: nano.keeper.schedule.map((entry) => ('shareOfStock' in entry.action ? ration(FRY_RATION) : entry)),
      },
    };
    const { state: opened } = openTank(setup, DEFAULT_CONFIG);
    const { id } = opened.fish[0];
    let logsRead = 0;
    const observe = (state: SimulationState): void => {
      const she = state.fish.find((f) => f.id === id);
      if (she) {
        sizes.push(fishSize(she));
        grown.push(mature(she.budget, fishParams(she)));
      }
      const laid = state.logs.slice(logsRead).some((log) => log.event === 'eggs-laid');
      if (firstBrood < 0 && laid) firstBrood = sizes.length - 1;
      logsRead = state.logs.length;
    };
    observe(opened);
    runForward(opened, { keeper: keeperOf(setup, opened), config: DEFAULT_CONFIG, days: DAYS, observe });
  });

  it('grows from her hatchling size past puberty until she broods, mature at her first brood', () => {
    expect(sizes[0]).toBeLessThan(1.2 * frySize('guppy'));
    expect(grown[0]).toBe(false);
    expect(firstBrood).toBeGreaterThan(0);
    expect(sizes[firstBrood - 1]).toBeGreaterThan(2 * frySize('guppy'));
    expect(grown[firstBrood - 1]).toBe(true);
  });

  it('fed, never shrinks, her broods made of her buffer and not her body, and never reaches grown', () => {
    expect(Math.max(...sizes)).toBeLessThan(100);
    for (let i = 1; i < sizes.length; i++) expect(sizes[i]).toBeGreaterThanOrEqual(sizes[i - 1]);
  });
});

/** One planted, one breeding and one with a colony. */
const REPLAYED = ['low-tech', 'guppy-pair', 'shrimp-tank'];

describe.each(SETUPS.map((setup) => [setup.name, setup] as const))('the %s tank', (_name, setup) => {
  const DAYS = 90;
  let state: SimulationState;
  beforeAll(() => {
    state = keep(setup, DAYS);
  }, BREEDING_TANK_MS);

  it('never holds a non-finite number', () => {
    expect(nonFinitePaths(state)).toEqual([]);
  });

  if (REPLAYED.includes(setup.name)) {
    it('runs the same life twice on one rng seed', () => {
      expect(keep(setup, DAYS)).toStrictEqual(state);
    }, BREEDING_TANK_MS);
  }
});
