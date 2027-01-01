import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, HEALTHY_CONDITION, applyAction, type SimulationState } from '../../index.js';
import { runForward } from '../../keeper/index.js';
import type { Species } from '../draw/catalogue.js';
import { DAY, total } from '../figures.js';
import { carryOn, lifeOf } from '../hands/keeping.js';
import { tollOn } from '../lenses/condition.js';
import { carried, handled } from '../tank/tank.js';
import type { LabTank } from '../terms.js';
import { fishOf, labTankOf, tankOf } from '../testing.js';
import { REPAIR, gainedIn, lostIn, recordedDay, type Fare, type FaredHour } from './day.js';


const TANK = labTankOf(
  tankOf(
    { filter: { enabled: true }, light: { enabled: true }, initialTemperature: 25, roomTemperature: 25 },
    ...fishOf(3, 'neon_tetra'),
    ...fishOf(1, 'angelfish'),
    { type: 'addColony', species: 'nerite', count: 4 },
    { type: 'addPlant', species: 'java_fern', initialSize: 40 }
  ),
  { keeper: { hour: 17, schedule: [{ every: 1, action: { type: 'feed', pinches: 1 } }] } }
);

const on = (tank: LabTank, ...beats: number[]): LabTank => beats.reduce((now, hours) => carried(now, carryOn(lifeOf(now), now.state.tick + hours)), tank);

const standing = ({ fish, colonies, plants }: SimulationState): Map<string, { species: Species; condition: number }> =>
  new Map<string, { species: Species; condition: number }>([
    ...fish.map(({ id, species, health }) => [id, { species, condition: health }] as const),
    ...colonies.map(({ species, condition }) => [species, { species, condition }] as const),
    ...plants.map(({ id, species, condition }) => [id, { species, condition }] as const),
  ]);
const net = (fare: Fare): number => gainedIn(fare) - lostIn(fare);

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

  it('has what the surroundings offered beside what each could use of it, by what it is missing', () => {
    const at = (health: number): Fare => {
      const state = { ...TANK.state, fish: TANK.state.fish.map((fish) => ({ ...fish, health })) };
      return Object.values(on({ ...TANK, state }, 1).day[0]!.fares.neon_tetra!)[0]!;
    };
    const used = ({ gains }: Fare): number => Object.entries(gains).reduce((sum, [by, points]) => (by === REPAIR ? sum : sum + points), 0);
    const [whole, half] = [at(100), at(50)];
    expect(whole.offered).toBeGreaterThan(0);
    expect(used(whole)).toBe(0);
    expect(used(half)).toBeCloseTo(half.offered! / 2, 9);
  });

  it('has what each fish ate of what left the water, whoever put it there', () => {
    const fed = on(handled(on(TANK, 3), { hand: 'feed', settings: { type: 'feed', pinches: 2 } }), 4);
    const ate = fed.day.slice(-4).flatMap(({ fares }) => (['neon_tetra', 'angelfish'] as const).flatMap((species) => Object.values(fares[species]!).map(({ ate: { food = 0 } = {} }) => food)));
    const gone = fed.days.moved.food.drains['feeding/fish']!;
    expect(ate.every((grams) => grams > 0)).toBe(true);
    expect(total(ate)).toBeCloseTo(total(gone), 4);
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

describe('a fall', () => {
  const GAIN = 0.013;
  /** Whether one is falling, hour by hour, that loses so much in each and earns it back on what it is missing. */
  function falls(cost: (hour: number) => number, hours = 10 * DAY, from = 100): { falling: boolean[]; condition: number[] } {
    let condition = from;
    const run = Array.from({ length: hours }, (_, hour): FaredHour => {
      const [costs, earned] = [{ ph: cost(hour) }, GAIN * (100 - condition)];
      condition += earned - costs.ph;
      return { tick: hour + 1, fares: { neon_tetra: { fish: { condition, costs, gains: { [REPAIR]: earned } } } } };
    });
    const falling: boolean[] = [];
    let day: ReturnType<typeof recordedDay> = [];
    for (const hour of run) {
      day = recordedDay(day, [hour]);
      falling.push(day.at(-1)!.fares.neon_tetra!.fish!.isFalling);
    }
    return { falling, condition: run.map(({ fares }) => fares.neon_tetra!.fish!.condition) };
  }
  /** What one loses in an hour that settles at a condition, the same all day or all of it in six hours. */
  const settlesAt = (at: number, swings = false) => (hour: number): number => GAIN * (100 - at) * (swings ? (hour % DAY < 6 ? 4 : 0) : 1);

  it('is not a newcomer settling in good health, at whatever hour what harms it does', () => {
    for (const swings of [false, true]) {
      const { falling, condition } = falls(settlesAt(90, swings));
      expect(condition[DAY]).toBeLessThan(98);
      expect(falling).not.toContain(true);
    }
  });

  it('is one that settles under it, told within a day or so', () => {
    const { falling, condition } = falls(settlesAt(HEALTHY_CONDITION - 15));
    const first = falling.indexOf(true);
    expect(first).toBeLessThan(DAY);
    expect(condition[first]).toBeGreaterThan(HEALTHY_CONDITION);
  });

  it('is a harm that comes to one long settled, from its first point', () => {
    const { falling, condition } = falls((hour) => (hour < 8 * DAY ? settlesAt(97)(hour) : 1), 9 * DAY);
    const first = falling.indexOf(true);
    expect(first).toBeGreaterThanOrEqual(8 * DAY);
    expect(condition[8 * DAY - 1]! - condition[first]!).toBeLessThan(2.1);
    expect(falling.slice(first)).not.toContain(false);
  });

  it('is a slow slide in good health, and does not come and go', () => {
    const { falling, condition } = falls((hour) => settlesAt(98 - Math.max(0, hour - 4 * DAY) / 20, true)(hour), 14 * DAY);
    const first = falling.indexOf(true);
    expect(condition[first]).toBeGreaterThan(HEALTHY_CONDITION + 10);
    expect(falling.slice(first)).not.toContain(false);
  });

  it('is judged the same however the hours are joined', () => {
    const hours = Array.from({ length: 4 * DAY }, (_, hour): FaredHour => ({ tick: hour + 1, fares: { neon_tetra: { fish: { condition: 100 - hour / 10, costs: { ph: 0.1 }, gains: {} } } } }));
    expect(hours.reduce((day, hour) => recordedDay(day, [hour]), recordedDay([], []))).toEqual(recordedDay(recordedDay([], hours.slice(0, 30)), hours.slice(30)));
  });
});

describe('a colony a hand made another of', () => {
  const failing = { ...TANK, state: { ...TANK.state, colonies: TANK.state.colonies.map((colony) => ({ ...colony, condition: 60 })) } };
  const after = on(failing, 8);
  const taken = (tank: LabTank, hand: 'addColony' | 'removeColony' | 'dose', settings: object): LabTank => {
    const left = handled(tank, { hand, settings });
    expect(left).not.toBe(tank);
    return left;
  };

  it('has none of what the old one went through', () => {
    const replaced = taken(taken(after, 'removeColony', { species: 'nerite', share: 1 }), 'addColony', { species: 'nerite', count: 5 });
    const joined = taken(after, 'addColony', { species: 'nerite', count: 5 });
    const picked = taken(after, 'removeColony', { species: 'nerite', share: 0.5 });
    for (const tank of [replaced, joined, picked]) {
      expect(tollOn(tank, 'nerite', 'nerite')).toBeNull();
      expect(tank.day.map(({ fares }) => fares.neon_tetra)).toEqual(after.day.map(({ fares }) => fares.neon_tetra));
      expect(tollOn(on(tank, 1), 'nerite', 'nerite')).toMatchObject({ hours: 1 });
    }
  });

  it('is not made another by what is done to the water', () => {
    expect(taken(after, 'dose', { ml: 1 }).day).toEqual(after.day);
  });
});
