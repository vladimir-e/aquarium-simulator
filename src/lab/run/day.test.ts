import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, applyAction, type SimulationState } from '../../index.js';
import { runForward } from '../../keeper/index.js';
import type { Species } from '../draw/catalogue.js';
import { DAY } from '../figures.js';
import { carryOn, lifeOf } from '../hands/keeping.js';
import { carried } from '../tank/tank.js';
import type { LabTank } from '../terms.js';
import { fishOf, labTankOf, tankOf } from '../testing.js';
import type { Fare } from './day.js';

const TANK = labTankOf(
  tankOf(
    { filter: { enabled: true }, light: { enabled: true }, initialTemperature: 25, roomTemperature: 25 },
    ...fishOf(3, 'neon_tetra'),
    ...fishOf(1, 'angelfish'),
    { type: 'addColony', species: 'nerite', count: 4 },
    { type: 'addPlant', species: 'java_fern', initialSize: 40 }
  ),
  { keeper: { hour: 17, schedule: [{ every: 1, action: { type: 'feed', shareOfStock: 0.02 } }] } }
);

const on = (tank: LabTank, ...beats: number[]): LabTank => beats.reduce((now, hours) => carried(now, carryOn(lifeOf(now), now.state.tick + hours)), tank);

const standing = ({ fish, colonies, plants }: SimulationState): Map<string, { species: Species; condition: number }> =>
  new Map<string, { species: Species; condition: number }>([
    ...fish.map(({ id, species, health }) => [id, { species, condition: health }] as const),
    ...colonies.map(({ species, condition }) => [species, { species, condition }] as const),
    ...plants.map(({ id, species, condition }) => [id, { species, condition }] as const),
  ]);
const net = ({ earned, costs }: Fare): number => earned - Object.values(costs).reduce((sum, points) => sum + points, 0);

describe('the day a tank carries', () => {
  const after = on(TANK, 8);

  it('has each one as the tank had it at that hour', () => {
    expect(after.day.map(({ tick }) => tick)).toEqual(Array.from({ length: 8 }, (_, i) => TANK.state.tick + 1 + i));
    for (const { tick, fares } of after.day) {
      const held = standing(runForward(TANK.state, { keeper: TANK.keeper, config: DEFAULT_CONFIG, untilTick: tick }).state);
      expect(Object.values(fares).flatMap((all) => Object.keys(all)).sort()).toEqual([...held.keys()].sort());
      for (const [id, { species, condition }] of held) expect(fares[species]![id]!.condition).toBeCloseTo(condition, 9);
    }
  });

  it('adds up to what became of each of them', () => {
    const [was, is] = [standing(TANK.state), standing(after.state)];
    for (const [id, { species, condition }] of is) {
      const sum = after.day.reduce((all, { fares }) => all + net(fares[species]![id]!), 0);
      expect(sum).toBeCloseTo(condition - was.get(id)!.condition, 6);
    }
  });

  it('is the same however the hours are run', () => {
    expect(on(TANK, 1, 1, 1, 1, 1, 1, 1, 1).day).toEqual(after.day);
    expect(on(TANK, 7, 1).day).toEqual(after.day);
  });

  it('is the last day and no more', () => {
    const { day, state } = on(TANK, 20, 20);
    expect(day.map(({ tick }) => tick)).toEqual(Array.from({ length: DAY }, (_, i) => state.tick - DAY + 1 + i));
  });

  it('has a fish from the hour it was put in', () => {
    const { state } = applyAction(after.state, fishOf(1, 'neon_tetra')[0]!, DEFAULT_CONFIG);
    const { id } = state.fish.find((fish) => !after.state.fish.some((one) => one.id === fish.id))!;
    const { day } = on({ ...after, state }, 3);
    expect(day.filter(({ fares }) => fares.neon_tetra![id]).map(({ tick }) => tick)).toEqual([1, 2, 3].map((hour) => after.state.tick + hour));
  });

  it('has the hour a species died in, and nothing of it after', () => {
    const failing = { ...after.state, fish: after.state.fish.map((fish) => (fish.species === 'angelfish' ? { ...fish, health: 0.5 } : fish)), resources: { ...after.state.resources, kh: after.state.resources.kh * 20 } };
    const tank = on({ ...after, state: failing }, 4);
    expect(tank.state.fish.some(({ species }) => species === 'angelfish')).toBe(false);
    const conditions = tank.day.slice(-4).map(({ fares }) => Object.values(fares.angelfish ?? {}).map(({ condition }) => condition));
    const last = conditions.findIndex(([condition]) => condition === 0);
    expect(last).toBeGreaterThanOrEqual(0);
    expect(conditions.slice(last + 1).flat()).toEqual([]);
  });
});
