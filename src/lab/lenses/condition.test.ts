import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, applyAction, type SimulationState } from '../../index.js';
import { carryOn, lifeOf } from '../hands/keeping.js';
import { gainedIn, lostIn } from '../run/day.js';
import { carried } from '../tank/tank.js';
import type { LabTank } from '../terms.js';
import { fishOf, labTankOf, livedDay, tankOf } from '../testing.js';
import { courseOf, judgeOf } from './condition.js';

const NEONS = tankOf({ filter: { enabled: true } }, ...fishOf(4, 'neon_tetra'));
/** The neon tetras at these conditions. */
const at = (...healths: number[]): SimulationState => ({ ...NEONS, fish: healths.map((health, i) => ({ ...NEONS.fish[i]!, health })) });
const less = (state: SimulationState, i: number): SimulationState => ({ ...state, fish: state.fish.filter((_, each) => each !== i) });
const course = (tank: LabTank): string | null => courseOf(tank, 'neon_tetra');

describe('the course of a species', () => {
  const FALLS = { costs: { ph: 0.3 }, earned: 0.1 };
  const HARMED = { costs: { ph: 0.3 } };
  const HOLDS = { costs: { ph: 0.3 }, earned: 0.3 };

  it('is not moved by one put in among them, weaker or stronger', () => {
    for (const health of [70, 96, 100]) {
      const state = at(98, 97, 97, health);
      const newcomer = state.fish[3]!.id;
      const tank = (hours: number): LabTank => labTankOf(state, { day: livedDay(state, (ago, { id }) => (id !== newcomer ? HOLDS : ago < hours ? { costs: { ph: 0.1 } } : null)) });
      expect([course(tank(0)), course(tank(3))]).toEqual(['steady', 'steady']);
    }
  });

  it('is theirs still where the weakest is gone and the rest decline', () => {
    const state = at(60, 90, 90, 90);
    const day = livedDay(state, () => FALLS);
    expect(course(labTankOf(state, { day }))).toBe('falling');
    expect(judgeOf(labTankOf(less(state, 0), { day }), 'neon_tetra')).toMatchObject({ condition: 90, toll: { course: 'falling' }, isWeakest: true });
  });

  it('is not the fall of one that is gone', () => {
    const state = at(20, 97, 97, 97);
    const day = livedDay(state, (_, { id }) => (id === state.fish[0]!.id ? FALLS : HOLDS));
    expect(course(labTankOf(state, { day }))).toBe('falling');
    expect(course(labTankOf(less(state, 0), { day }))).toBe('steady');
  });

  it('is a fall where any of them falls, however well the weakest holds', () => {
    const state = at(90, 97, 97, 97);
    const tank = labTankOf(state, { day: livedDay(state, (_, { id }) => (id === state.fish[2]!.id ? FALLS : HOLDS)) });
    expect(judgeOf(tank, 'neon_tetra')).toMatchObject({ id: state.fish[2]!.id, toll: { course: 'falling' }, isWeakest: false });
  });

  it('is read off a newcomer only where nobody else tells one', () => {
    const state = at(95, 95, 95, 95);
    expect(course(labTankOf(state, { day: livedDay(state, () => HARMED, 6) }))).toBe('falling');
    expect(course(labTankOf(state, { day: livedDay(state, () => HARMED, 3) }))).toBeNull();
    expect(course(labTankOf(state, { day: livedDay(state, () => ({ earned: 0.5 }), 12) }))).toBeNull();
    expect(course(labTankOf(state, { day: livedDay(state, () => ({ earned: 0.5 })) }))).toBe('mending');
  });
});

describe('under the engine', () => {
  const on = (tank: LabTank, hours: number): LabTank => carried(tank, carryOn(lifeOf(tank), tank.state.tick + hours));
  const FED: Pick<LabTank, 'keeper'> = { keeper: { schedule: [{ every: 1, action: { type: 'feed', shareOfStock: 0.02 } }] } };
  const lived = on(labTankOf(tankOf({ filter: { enabled: true }, initialTemperature: 25, roomTemperature: 25 }, ...fishOf(4, 'neon_tetra')), FED), 72);

  it('fish put in among settled ones do not make them fall', () => {
    expect(course(lived)).not.toBe('falling');
    let tank = { ...lived, state: [...fishOf(3, 'neon_tetra')].reduce((state, action) => applyAction(state, action, DEFAULT_CONFIG).state, lived.state) };
    for (let hour = 0; hour < 26; hour++) {
      expect(course(tank)).not.toBe('falling');
      tank = on(tank, 1);
    }
  });

  it('a harm past what they make back is a fall, whoever is taken out, and its numbers add up', () => {
    const hard = { ...lived.state, resources: { ...lived.state.resources, kh: lived.state.resources.kh * 6 } };
    const tank = on({ ...lived, state: hard }, 24);
    const judge = judgeOf(tank, 'neon_tetra')!;
    expect(judge).toMatchObject({ toll: { course: 'falling', hours: 24, costs: expect.arrayContaining([expect.objectContaining({ by: 'ph' })]) } });
    const [first] = tank.day.map(({ fares }) => fares.neon_tetra![judge.id]!);
    expect(first!.condition - gainedIn(first!) + lostIn(first!) + judge.toll.net).toBeCloseTo(judge.condition, 6);
    const others = { ...tank, state: { ...tank.state, fish: tank.state.fish.filter(({ id }) => id !== judge.id) } };
    expect(course(others)).toBe('falling');
    expect(course(on(others, 1))).toBe('falling');
  });
});
