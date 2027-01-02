import { describe, expect, it } from 'vitest';
import { FOOD_RECIPE, type Fault } from '../../index.js';
import { DAY } from '../figures.js';
import { dismissed, seenBy } from './faults.js';

const warmed = (past: number, tick?: number): Fault & { tick?: number } => ({ resource: 'temperature', cause: 'heater', past, bound: !Number.isFinite(past) ? null : past > 0 ? 'max' : 'min', ...(tick !== undefined && { tick }) });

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
    const eaten = (times: number, grams: number): Fault => ({ resource: 'food', cause: 'feeding', part: 'fish', bound: 'min', past: { ...FOOD_RECIPE, grams: -times * grams } });
    expect(seenBy(5, [], [eaten(1, 2), eaten(2, 2)])).toMatchObject([{ bound: 'min', past: 6 }]);
    expect(seenBy(5, [], [warmed(NaN)])).toMatchObject([{ bound: null, past: 0 }]);
  });

  it('that came while the tank was run ahead are counted by the hour, and stay until they are dismissed', () => {
    const ran = seenBy(20 * DAY, [], [warmed(1, 10), warmed(1, 10), warmed(1, 11), warmed(2, 4 * DAY)], { isAhead: true });
    expect(ran).toMatchObject([{ ahead: 3, past: 2, since: 4 * DAY, last: 4 * DAY }]);
    const later = seenBy(30 * DAY, ran, [warmed(1, 30 * DAY)]);
    expect(later).toMatchObject([{ ahead: 3, last: 30 * DAY }]);
    expect(dismissed(30 * DAY, later)).toMatchObject([{ ahead: 0, last: 30 * DAY }]);
    expect(dismissed(20 * DAY, ran)).toEqual([]);
    const played = seenBy(10, [], [warmed(1, 10)]);
    expect(dismissed(11, played)).toEqual(played);
  });

  it('tell a hand from the keeper', () => {
    const changed: Fault = { resource: 'temperature', cause: 'keeper', part: 'waterChange', past: 4, bound: 'max' };
    const seen = seenBy(5, seenBy(5, [], [changed]), [changed], { byHand: true });
    expect(seen.map(({ told }) => told)).toEqual([{ cause: 'keeper' }, { cause: 'hand' }]);
  });
});
