import { describe, expect, it } from 'vitest';
import { STOCK_KEYS } from '../../index.js';
import { READING_IDS } from '../../readings/index.js';
import type { SeenFault } from '../run/faults.js';
import { tankOf } from '../testing.js';
import { gravestFirst, metAt, nextFault, sayFault, saySince } from './faults.js';

const TANK = { ...tankOf({}), tick: 41 * 24 + 14 };
const NOW = TANK.tick;
const fault = (own: Partial<SeenFault> = {}): SeenFault => ({ told: { cause: 'heater' }, stock: 'temperature', bound: 'max', past: 5, since: NOW, last: NOW, ahead: 0, ...own });
const plain = (text: string): string => text.replaceAll('\u00a0', ' ');
const said = (own: Partial<SeenFault>, when?: 'ahead'): string => plain(sayFault(fault(own), TANK, when));

describe('a fault in words', () => {
  it('says who asked, for how much, and that there was no room, nothing there, or no number', () => {
    expect(said({ stock: 'water', told: { cause: 'ato' }, past: 3.785411784 })).toBe('In the last hour the top-off put in 1.0 gallons of water that the tank has no room for.');
    expect(said({ stock: 'potassium', told: { cause: 'uptake', part: 'plants' }, bound: 'min', past: 4.1 })).toBe('In the last hour the plants took 4.1 mg of potassium that was not there.');
    expect(said({ stock: 'nitrate', told: { cause: 'auto-doser' }, bound: null, past: 0 })).toBe('In the last hour the doser moved nitrate by an amount that is not a number.');
  });

  it('says what water is taken past', () => {
    expect(said({})).toBe('In the last hour the heater warmed the water 9.0 °F past 122 °F, the most the simulation can hold.');
    expect(said({ told: { cause: 'temperature-drift' }, bound: 'min' })).toBe('In the last hour the room cooled the water 9.0 °F past 32 °F, the least the simulation can hold.');
  });

  it('is told of an act before it is done, and of the hand that did it after', () => {
    expect(said({ told: { cause: 'hand' } }, 'ahead')).toMatch(/^This warms the water/);
    expect(said({ told: { cause: 'hand' } })).toMatch(/^Your hands warmed the water/);
    expect(saySince(fault({ told: { cause: 'hand' } }), TANK)).toBe('That was at 2 pm on day 42.');
  });

  it('says since when and for how long, and that it has stopped', () => {
    expect(saySince(fault(), TANK)).toBe('It first came at 2 pm on day 42.');
    expect(saySince(fault({ since: NOW - 4 }), TANK)).toBe('It has come every hour since 10 am on day 42, for 5 hours now.');
    expect(said({ since: NOW - 4, last: NOW - 1 })).toMatch(/^At 1 pm on day 42 the heater warmed/);
    expect(saySince(fault({ since: NOW - 4, last: NOW - 1 }), TANK)).toBe('It had come every hour since 10 am on day 42, for 4 hours, and has not since.');
    expect(saySince(fault({ since: NOW - 1, last: NOW - 1 }), TANK)).toBe('It has not come since.');
  });

  it('says in how many hours it came while the tank ran ahead, where its last stretch does not', () => {
    expect(saySince(fault({ last: NOW - 50, since: NOW - 50, ahead: 4 }), TANK)).toBe('While the tank ran ahead it came in 4 hours, and it has not come since.');
    expect(saySince(fault({ last: NOW - 50, since: NOW - 50, ahead: 1 }), TANK)).toBe('While the tank ran ahead it came in 1 hour, and it has not come since.');
    expect(saySince(fault({ ahead: 7 }), TANK)).toBe('It first came at 2 pm on day 42. While the tank ran ahead it came in 7 hours in all.');
    expect(saySince(fault({ since: NOW - 4, ahead: 5 }), TANK)).toBe('It has come every hour since 10 am on day 42, for 5 hours now.');
  });

  it('names every stock, never tells one as nothing, and leads to where it is read', () => {
    for (const stock of STOCK_KEYS) {
      for (const bound of ['max', 'min'] as const) expect(said({ stock, bound, past: 1e-9 })).toMatch(/under 0\.001/);
      expect(said({ stock, past: 1, bound: 'min' })).not.toMatch(/undefined|NaN/);
      expect(READING_IDS).toContain(metAt(fault({ stock })));
    }
  });
});

describe('several faults', () => {
  const [old, stopped, byHand] = [fault({ stock: 'food', since: NOW - 9 }), fault({ stock: 'iron', since: NOW - 30, last: NOW - 1 }), fault({ told: { cause: 'hand' } })];

  it('put a hand just laid on before what goes on, and that before what has stopped', () => {
    expect(gravestFirst([stopped, old, byHand])).toEqual([byHand, old, stopped]);
  });

  it('lead on one from another, and round', () => {
    const all = [stopped, old, byHand];
    expect(['ph', 'temp', 'food', 'fe'].map((at) => nextFault(all, at))).toEqual([byHand, old, stopped, byHand]);
    expect(nextFault([old], 'food')).toBe(old);
    expect(nextFault([], 'food')).toBeUndefined();
  });
});
