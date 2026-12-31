import { describe, expect, it } from 'vitest';
import { frySize, totalFishMass } from '../../index.js';
import { PRESETS } from '../../presets/index.js';
import { DAY } from '../figures.js';
import { freshTank } from '../grow/fresh.js';
import { handled } from '../tank/tank.js';
import type { LabTank } from '../terms.js';
import { fishOf, labTankOf, livedDay, livedOn, tankOf } from '../testing.js';
import { HEATED, animals, both, drained, holdsOn, leadFor, opened, tanksWith, unfed } from '../sweep.js';

const TIME = 240_000;

describe('the advice holds against the engine', () => {
  it.each(PRESETS.map(({ id }) => id))('on %s as it opens', (id) => {
    holdsOn(freshTank(id));
  }, TIME);

  it.each([21, 28])('after %i days in which nobody feeds it', (days) => {
    for (const id of tanksWith(both(HEATED, animals), 1)) holdsOn(unfed(opened(id), days));
  }, TIME);

  it('with one starving fish among fed ones', () => {
    for (const id of tanksWith(({ fish }) => fish.length > 9, 1)) expect(holdsOn(drained(opened(id), 5, (_, at) => at === 0)).offered).toBeGreaterThan(0);
  }, TIME);

  const HOME = { filter: { enabled: true }, substrate: { type: 'gravel' as const }, initialTemperature: 25, roomTemperature: 25 };

  it('with several colonies and one of them weak', () => {
    const state = tankOf(HOME, { type: 'addColony', species: 'cherry_shrimp', count: 20 }, { type: 'addColony', species: 'nerite', count: 6 }, { type: 'addColony', species: 'pest_snail', count: 30 });
    const weak = { ...state, colonies: state.colonies.map((colony) => (colony.species === 'nerite' ? { ...colony, condition: 25 } : colony)) };
    holdsOn(labTankOf(weak, { day: livedDay(weak, (_, { species }) => (species === 'nerite' ? { costs: { starvation: 0.3 } } : null)) }));
  }, TIME);

  it('with fry in it, and once the last of them is sold', () => {
    const tank = labTankOf(tankOf(HOME, ...fishOf(3, 'guppy'), { type: 'addFish', species: 'guppy', size: frySize('guppy') + 1 }));
    holdsOn(tank);
    const sold = handled(tank, { hand: 'sellFry', settings: {} });
    expect(totalFishMass(sold.state.fish)).toBeLessThan(totalFishMass(tank.state.fish));
    holdsOn(sold);
  }, TIME);

  it('with everybody dead, in a tank a day old, and in one with nothing in it', () => {
    const { state } = labTankOf(tankOf({ filter: { enabled: true } }, ...fishOf(1, 'betta')));
    const dead: LabTank = labTankOf({ ...state, resources: { ...state.resources, carrion: state.equipment.substrate.organicReserve }, fish: [] }, { history: labTankOf(state).history });
    holdsOn(dead);
    holdsOn(livedOn(labTankOf(tankOf({ filter: { enabled: true } }, ...fishOf(6, 'neon_tetra'))), DAY));
    expect(leadFor(labTankOf(tankOf({ filter: { enabled: false } }))).reach?.hand).toBe('filter');
  }, TIME);
});
