import { beforeAll, describe, it, expect } from 'vitest';
import type { SimulationState } from '../../simulation/state.js';
import { DEFAULT_CONFIG } from '../../simulation/config/index.js';
import { fishParams, fishSize, frySize } from '../../simulation/systems/fish-body.js';
import { mature } from '../../simulation/systems/deb.js';
import { BREEDING_TANK_MS } from '../../simulation/tests/breeding-tank.js';
import { nonFinitePaths } from '../../simulation/tests/leaves.js';
import { runForward } from '../../keeper/index.js';
import { SETUPS, openTank, toKeeper, type Setup } from '../scenarios/setups.js';

const keep = (setup: Setup, days: number): SimulationState =>
  runForward(openTank(setup, DEFAULT_CONFIG), { keeper: toKeeper(setup), config: DEFAULT_CONFIG, days }).state;

describe('a guppy stocked as a fry, among the fish that hunt her', () => {
  const DAYS = 180;
  const FRY_RATION = 0.1;
  const sizes: number[] = [];
  const grown: boolean[] = [];
  let firstBrood = -1;
  beforeAll(() => {
    const nano = SETUPS.find((candidate) => candidate.name === 'nano')!;
    const setup: Setup = {
      ...nano,
      fish: [
        { species: 'guppy', count: 1, sex: 'female', size: frySize('guppy') },
        { species: 'guppy', count: 1, sex: 'male' },
      ],
      schedule: nano.schedule.map((entry) =>
        'shareOfStock' in entry.action ? { ...entry, action: { ...entry.action, shareOfStock: FRY_RATION } } : entry
      ),
    };
    const opened = openTank(setup, DEFAULT_CONFIG);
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
    runForward(opened, { keeper: toKeeper(setup), config: DEFAULT_CONFIG, days: DAYS, observe });
  });

  it('grows from her hatchling size past puberty until she broods, mature at her first brood', () => {
    expect(sizes[0]).toBeCloseTo(frySize('guppy'), 10);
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

describe.each(SETUPS.map((setup) => [setup.name, setup] as const))('the %s tank', (_name, setup) => {
  const DAYS = 90;
  let state: SimulationState;
  beforeAll(() => {
    state = keep(setup, DAYS);
  }, BREEDING_TANK_MS);

  it('never holds a non-finite number', () => {
    expect(nonFinitePaths(state)).toEqual([]);
  });

  it('runs the same life twice on one rng seed', () => {
    expect(keep(setup, DAYS)).toStrictEqual(state);
  }, BREEDING_TANK_MS);
});
