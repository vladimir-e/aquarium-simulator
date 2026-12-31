import { describe, expect, it } from 'vitest';
import { edgesOf } from '../bands/bands.js';
import { reserveIn } from '../bands/gauges.js';
import { lifeOf } from '../hands/keeping.js';
import type { LabTank } from '../terms.js';
import { findingOf } from './finding.js';
import { mendFor, toMend } from './lead.js';
import { fishOf, labTankOf, livedDay, tankOf } from '../testing.js';
import { ROW_OF_CHIPS, chipsFor, speciesHeld, type Counted } from './species.js';

const chip = (species: Counted['species'], count: number, name: string, severity: Counted['severity'] = 'safe'): Counted => ({ species, count, name, severity });

it('counts everything alive by its species', () => {
  const state = tankOf(
    {},
    ...fishOf(1, 'betta'),
    ...fishOf(4, 'neon_tetra'),
    { type: 'addColony', species: 'nerite', count: 3 },
    { type: 'addPlant', species: 'anubias', initialSize: 40 }
  );
  expect(speciesHeld(labTankOf(state))).toEqual([chip('neon_tetra', 4, 'neon tetras'), chip('betta', 1, 'betta'), chip('nerite', 3, 'nerites'), chip('anubias', 1, 'anubias')]);
});

describe('chipsFor', () => {
  it('gives each species its own chip while a row holds them', () => {
    const row = (['neon_tetra', 'betta', 'guppy', 'corydoras', 'angelfish', 'nerite', 'pest_snail', 'cherry_shrimp'] as const)
      .slice(0, ROW_OF_CHIPS)
      .map((species) => chip(species, 2, species));
    expect(row).toHaveLength(ROW_OF_CHIPS);
    expect(chipsFor(row)).toEqual(row);
  });

  it('counts a crowd by role, drawn as the most numerous of each', () => {
    const held = [
      chip('neon_tetra', 20, 'neon tetras'),
      chip('guppy', 1, 'guppy'),
      chip('nerite', 3, 'nerites'),
      chip('pest_snail', 40, 'bladder snails'),
      chip('java_fern', 4, 'java ferns'),
      chip('anubias', 5, 'anubias'),
      chip('dwarf_hairgrass', 6, 'hairgrass'),
      chip('monte_carlo', 2, 'monte carlo'),
    ];
    expect(chipsFor(held)).toEqual([
      chip('neon_tetra', 20, 'neon tetras'),
      chip('guppy', 1, 'guppy'),
      chip('pest_snail', 43, 'snails'),
      chip('anubias', 9, 'on wood'),
      chip('dwarf_hairgrass', 8, 'carpets'),
    ]);
  });
});

describe('the stain on a chip', () => {
  const cold = tankOf({ initialTemperature: 15 }, ...fishOf(3, 'neon_tetra'), ...fishOf(1, 'betta'));
  const severities = (tank: Parameters<typeof speciesHeld>[0]): Record<string, string> => Object.fromEntries(speciesHeld(tank).map(({ species, severity }) => [species, severity]));

  it('is not for water out of a range that its animals stand unharmed', () => {
    expect(edgesOf(cold).temperature!.low!.watch).toBeGreaterThan(15 * 1.8 + 32);
    expect(severities(labTankOf(cold))).toEqual({ neon_tetra: 'safe', betta: 'safe' });
  });

  it('is for the worst of its species, by its own condition', () => {
    const { alert } = edgesOf(cold).weakestFish!.low!;
    const [first, ...others] = cold.fish;
    expect(severities(labTankOf({ ...cold, fish: [{ ...first!, health: alert / 2 }, ...others] }))).toEqual({ neon_tetra: 'alert', betta: 'safe' });
  });

  it('is for one that loses more in a day than it makes back, and not for one that breathes by the day', () => {
    const at = { ...cold, fish: cold.fish.map((fish) => ({ ...fish, health: 90 })) };
    const stains = (earned: (ago: number) => number, hours?: number): Record<string, string> => severities(labTankOf(at, { day: livedDay(at, (ago) => ({ costs: { ph: 1 }, earned: earned(ago) }), hours) }));
    expect(stains(() => 0.75)).toEqual({ neon_tetra: 'watch', betta: 'watch' });
    expect(stains((ago) => 1 + Math.sin((ago / 24) * 2 * Math.PI))).toEqual({ neon_tetra: 'safe', betta: 'safe' });
    expect(stains(() => 0.95, 12)).toEqual({ neon_tetra: 'safe', betta: 'safe' });
  });
});

describe('a species that goes hungry', () => {
  const fed = tankOf({}, ...fishOf(2, 'neon_tetra'), ...fishOf(6, 'angelfish'));
  const tankAt = (percent: number): LabTank => {
    const { state } = labTankOf(fed);
    const thin = (fish: (typeof state.fish)[number]): typeof fish => ({ ...fish, budget: { ...fish.budget, reserve: (fish.budget.reserve * percent) / reserveIn(fish) } });
    return labTankOf({ ...state, fish: state.fish.map((fish) => (fish.species === 'neon_tetra' ? thin(fish) : fish)) });
  };
  const { watch, alert } = edgesOf(fed).fishFed!.low!;
  const severityIn = (tank: LabTank): string => speciesHeld(tank).find(({ species }) => species === 'neon_tetra')!.severity;

  it('is stained by its own reserve, however well the rest are fed', () => {
    expect([watch * 1.2, (watch + alert) / 2, alert / 2].map((percent) => severityIn(tankAt(percent)))).toEqual(['safe', 'watch', 'alert']);
  });

  it('is what is found, and what is to be fed', () => {
    const tank = tankAt(alert / 2);
    expect(findingOf(tank)).toMatchObject({ severity: 'alert', at: { gauge: 'fishFed', species: 'neon_tetra' }, sentence: expect.stringMatching(/^The neon tetras are starving, with \d+% of their reserve left$/) });
    expect(mendFor(lifeOf(tank), toMend(tank)!)?.reach?.hand).toBe('feed');
  });
});
