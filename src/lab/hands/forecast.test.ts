import { describe, expect, it } from 'vitest';
import { frySize, isOvergrown, type SimulationState } from '../../index.js';
import { KEEPER_HOUR, type Chore } from '../../keeper/index.js';
import { ahead, fishOf, labTankOf, tableFor, tankOf } from '../testing.js';
import type { LabTank, Reach } from '../terms.js';
import { reached } from './index.js';

const FROZEN = { initialTemperature: 6, roomTemperature: 6 };

/** A tank as the keeper comes to it, with one that the hour then kills. */
function visited(state: SimulationState, doomed: string, ...chores: Chore[]): LabTank {
  const spent = { nitrate: 0, phosphate: 0, potassium: 0, iron: 0 };
  return labTankOf(
    {
      ...state,
      tick: KEEPER_HOUR,
      fish: state.fish.map((fish) => (fish.id === doomed ? { ...fish, health: 1e-6 } : fish)),
      plants: state.plants.map((plant) => (plant.id === doomed ? { ...plant, condition: 1e-6, budget: { ...plant.budget, reserve: 0, stores: spent } } : plant)),
    },
    { keeper: { schedule: chores.map((action) => ({ every: 1, action })) } }
  );
}

const livesIn = (tank: LabTank, reach?: Reach): ReturnType<typeof ahead>['told']['lives'] => ahead(tank, reach).told.lives;

describe('who is taken out in the hour another dies', () => {
  it('is no dead plant, where the keeper thins them', () => {
    const one = tankOf(FROZEN, { type: 'addPlant', species: 'java_fern', initialSize: 80 });
    const planted = { ...one, plants: Array.from({ length: 80 }, (_, at) => ({ ...one.plants[0]!, id: `fern-${at}`, age: at })) };
    const doomed = planted.plants.at(-1);
    const tank = visited(planted, doomed!.id, { type: 'thinPlanting' });
    expect(isOvergrown(tank.state)).toBe(true);
    const { takenOut } = ahead(tank);
    const lives = livesIn(tank);
    expect(takenOut.size).toBeGreaterThan(0);
    expect(Object.keys(lives).filter((id) => takenOut.has(id))).toEqual([]);
    expect(Object.keys(lives).length + takenOut.size).toBe(planted.plants.length);
    expect(Object.keys(lives).filter((id) => lives[id]!.condition[1] === null)).toEqual([doomed!.id]);
  });

  const stocked = tankOf(FROZEN, ...fishOf(3, 'neon_tetra'), { type: 'addFish', species: 'guppy', size: frySize('guppy') + 1 }, { type: 'addColony', species: 'nerite', count: 4 }, { type: 'addColony', species: 'cherry_shrimp', count: 20 });
  const [doomed, sound] = stocked.fish;
  const fry = stocked.fish.find(({ species }) => species === 'guppy')!;

  it('is no dead animal, where the keeper sells the fry and moves a colony out', () => {
    const tank = visited(stocked, doomed!.id, { type: 'sellFry' }, { type: 'removeColony', species: 'nerite' }, { type: 'removeColony', species: 'cherry_shrimp', share: 0.5 });
    const lives = livesIn(tank);
    expect([...ahead(tank).takenOut].sort()).toEqual([fry.id, 'nerite'].sort());
    expect(Object.keys(lives).sort()).toEqual([...stocked.fish.filter((one) => one !== fry).map(({ id }) => id), 'cherry_shrimp'].sort());
    expect(Object.keys(lives).filter((id) => lives[id]!.condition[1] === null)).toEqual([doomed!.id]);
  });

  it('is nobody an act harms, where a hand takes them out', () => {
    const tank = visited(stocked, doomed!.id);
    const sell = tableFor(tank).rows.find(({ reach }) => reach.hand === 'sellFry')!;
    expect(reached(tank.state, sell.reach).fish).not.toContainEqual(expect.objectContaining({ id: fry.id }));
    expect(livesIn(tank)[sound!.id]!.condition[1]).not.toBeNull();
    expect([sell.done.lives[doomed!.id]!.condition[1], fry.id in sell.done.lives, sell.harm]).toEqual([null, false, null]);
  });
});
