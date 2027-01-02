import { describe, expect, it } from 'vitest';
import { FOOD_RECIPE, type Fault } from '../../index.js';
import { DAY } from '../figures.js';
import { seenBy } from './faults.js';

const warmed = (past: number, tick?: number): Fault & { tick?: number } => ({ resource: 'temperature', cause: 'heater', past, ...(tick !== undefined && { tick }) });

describe('the faults a tank stands with', () => {
  it('are one for all of a kind, since the hour it first came, at the amount of its latest', () => {
    const seen = seenBy(12, [], [warmed(1, 10), warmed(2, 11), warmed(3, 12), { ...warmed(-1, 12) }]);
    expect(seen).toMatchObject([
      { told: { cause: 'heater' }, stock: 'temperature', bound: 'max', past: 3, since: 10, last: 12 },
      { bound: 'min', past: 1, since: 12, last: 12 },
    ]);
  });

  it('go on over the runs a tank is carried in, and start again after an hour without', () => {
    const first = seenBy(10, [], [warmed(1, 10)]);
    expect(seenBy(11, first, [warmed(1, 11)])).toMatchObject([{ since: 10, last: 11 }]);
    expect(seenBy(12, first, [warmed(1, 12)])).toMatchObject([{ since: 12, last: 12 }]);
  });

  it('are still there for the rest of a day without them, and gone with it', () => {
    const seen = seenBy(10, [], [warmed(1, 10)]);
    expect(seenBy(10 + DAY - 1, seen, [])).toEqual(seen);
    expect(seenBy(10 + DAY, seen, [])).toEqual([]);
  });

  it('add up within an hour, and hold no amount that is not a number', () => {
    const eaten = (times: number, grams: number): Fault => ({ resource: 'food', cause: 'feeding', part: 'fish', past: { ...FOOD_RECIPE, grams: -times * grams } });
    expect(seenBy(5, [], [eaten(1, 2), eaten(2, 2)])).toMatchObject([{ bound: 'min', past: 6 }]);
    expect(seenBy(5, [], [warmed(NaN)])).toMatchObject([{ bound: null, past: 0 }]);
  });

  it('tell a hand from the keeper', () => {
    const changed: Fault = { resource: 'temperature', cause: 'keeper', part: 'waterChange', past: 4 };
    const seen = seenBy(5, seenBy(5, [], [changed]), [changed], { byHand: true });
    expect(seen.map(({ told }) => told)).toEqual([{ cause: 'keeper' }, { cause: 'hand' }]);
  });
});
