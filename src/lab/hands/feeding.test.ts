import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, type SimulationState } from '../../index.js';
import { RATIONS_PER_PINCH, dayRation, foodIn } from '../../keeper/index.js';
import { fishOf, tankOf } from '../testing.js';
import { choreSays } from './chores.js';
import { PINCH, RATION, rationOf, sayFeeding, sayFood, type Feeding } from './feeding.js';
import { HANDS } from './index.js';

const HOME = { initialTemperature: 25, heater: { enabled: true, targetTemperature: 25 } };
const SCHOOL = tankOf(HOME, ...fishOf(6, 'neon_tetra'), { type: 'addColony', species: 'nerite', count: 4 });
const CREW = tankOf(HOME, { type: 'addColony', species: 'cherry_shrimp', count: 20 });
const { feed } = HANDS;

const opens = (state: SimulationState, action?: Feeding): object | string => feed.start(state, { schedule: action ? [{ every: 1, action }] : [] });

describe('a feeding', () => {
  it('is said as its keeper measures it, by the act and by the chore alike', () => {
    const SAYS: [Feeding, string][] = [[PINCH, 'a pinch'], [RATION, 'a ration'], [{ type: 'feed', pinches: 3 }, '3 pinches'], [{ type: 'feed', rations: 2 }, '2 rations'], [{ type: 'feed', amount: 0.03 }, '30 mg'], [{ type: 'feed', amount: 0.5 }, '0.50 g']];
    for (const [feeding, says] of SAYS) expect([sayFeeding(feeding, SCHOOL), feed.title(feeding, SCHOOL), choreSays(feeding, SCHOOL)]).toEqual([says, `Feed ${says}`, `Feed ${says}`]);
  });

  it('opens as the keeper feeds, on a pinch where nobody does, and by weight where no fish sets a ration', () => {
    expect(opens(SCHOOL)).toEqual(PINCH);
    for (const feeding of [PINCH, RATION, { type: 'feed', pinches: 2 }, { type: 'feed', amount: 0.07 }] as Feeding[]) expect(opens(SCHOOL, feeding)).toEqual(feeding);
    expect(opens(CREW, { type: 'feed', amount: 0.03 })).toEqual({ type: 'feed', amount: 0.03 });
    expect(opens(CREW)).toMatchObject({ amount: expect.any(Number) as number });
    expect(opens(tankOf(HOME))).toBe('nobody to feed');
  });

  it('puts in what the keeper weighs out for these fish', () => {
    for (const feeding of [PINCH, RATION]) {
      const put = feed.do(SCHOOL, feeding).resources.food.grams - SCHOOL.resources.food.grams;
      expect(put).toBeCloseTo(foodIn(feeding, SCHOOL, DEFAULT_CONFIG), 9);
      expect(feed.controls(feeding, SCHOOL)).toMatchObject([{ says: `${sayFeeding(feeding, SCHOOL)}, ${sayFood(put)}` }]);
    }
    expect(rationOf(SCHOOL)).toBe(dayRation(SCHOOL, DEFAULT_CONFIG));
  });

  it('goes up by the ration, and is told in pinches from one on', () => {
    const [control] = feed.controls(RATION, SCHOOL);
    if (control?.kind !== 'amount') throw new Error('no slider');
    for (let rations = control.min; rations <= control.max; rations++) {
      const feeding = control.to(rations) as Feeding;
      expect('pinches' in feeding).toBe(rations >= RATIONS_PER_PINCH);
      expect(foodIn(feeding, SCHOOL, DEFAULT_CONFIG)).toBeCloseTo(rations * rationOf(SCHOOL), 9);
      expect(feed.controls(feeding, SCHOOL)).toMatchObject([{ value: rations }]);
    }
  });
});
