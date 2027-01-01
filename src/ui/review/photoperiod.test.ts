import { describe, it, expect } from 'vitest';
import { photoperiodSpans } from './photoperiod';
import type { History } from '../../keeper/index.js';
import { historyOver, hours } from '../../cli/__tests__/history.js';

function buffer(from: number, count: number, lit: (tick: number) => boolean): History {
  return historyOver(hours(from, from + count - 1), { light: (tick) => (lit(tick) ? 40 : 0) });
}

const eightToTwo = (tick: number): boolean => tick % 24 >= 8 && tick % 24 < 14;

describe('photoperiodSpans', () => {
  it('lights the hours the buffer recorded the fixture running', () => {
    expect(photoperiodSpans(buffer(0, 49, eightToTwo))).toEqual([
      { from: 8, to: 14 },
      { from: 32, to: 38 },
    ]);
  });

  it('clips a period the buffer opens inside, and lights one it ends inside through', () => {
    expect(photoperiodSpans(buffer(10, 25, eightToTwo))).toEqual([
      { from: 10, to: 14 },
      { from: 32, to: 35 },
    ]);
  });

  it('lights the last hour the buffer recorded, where that hour is the only one lit', () => {
    expect(photoperiodSpans(buffer(6, 3, eightToTwo))).toEqual([{ from: 8, to: 9 }]);
  });

  it('lights nothing on an empty buffer, or one that never saw the fixture on', () => {
    expect(photoperiodSpans(buffer(0, 0, eightToTwo))).toEqual([]);
    expect(photoperiodSpans(buffer(0, 49, () => false))).toEqual([]);
  });

  it('carries a period that runs past midnight into the day it ends on', () => {
    const eightPmToFour = (tick: number): boolean => tick % 24 >= 20 || tick % 24 < 4;
    expect(photoperiodSpans(buffer(24, 7, eightPmToFour))).toEqual([{ from: 24, to: 28 }]);
  });

  it('leaves the hours already run where they were when the fixture is retimed', () => {
    const later = (tick: number): boolean => tick % 24 >= 18 && tick % 24 < 22;
    const retimed = buffer(0, 49, (tick) => (tick < 24 ? eightToTwo(tick) : later(tick)));

    expect(photoperiodSpans(retimed)).toEqual([
      { from: 8, to: 14 },
      { from: 42, to: 46 },
    ]);
  });
});
