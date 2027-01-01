import { describe, it, expect } from 'vitest';
import { sliceHistory, windowRange, sliceLogs, WINDOW_TICKS } from './window';
import type { History } from '../../keeper/index.js';
import { historyOver, hours } from '../../cli/__tests__/history.js';
import { createLog, type LogEntry } from '../../simulation/index.js';

const history = (last: number): History => historyOver(hours(0, last));

describe('sliceHistory', () => {
  it('returns the whole buffer for the run window', () => {
    const h = history(200);
    expect(sliceHistory(h, 'run')).toBe(h);
  });

  it('keeps the trailing span for bounded windows', () => {
    const h = history(200);
    const day = sliceHistory(h, '24h');
    expect(day.ticks).toHaveLength(WINDOW_TICKS['24h']);
    expect(day.ticks[0]).toBe(177);
    expect(day.ticks[day.ticks.length - 1]).toBe(200);

    const week = sliceHistory(h, '7d');
    expect(week.ticks).toHaveLength(WINDOW_TICKS['7d']);
    expect(week.ticks[0]).toBe(33);
  });

  it('degrades to the whole buffer when it is shorter than the window', () => {
    const h = history(5);
    expect(sliceHistory(h, '24h').ticks).toHaveLength(6);
    expect(sliceHistory(h, '7d').ticks).toHaveLength(6);
  });
});

describe('windowRange', () => {
  it('spans the whole run buffer for run', () => {
    expect(windowRange(history(36), 'run')).toEqual({ minTick: 0, maxTick: 36 });
  });

  it('spans the trailing window for 24h', () => {
    expect(windowRange(history(36), '24h')).toEqual({ minTick: 13, maxTick: 36 });
  });

  it('is null for empty history', () => {
    expect(windowRange(historyOver([]), 'run')).toBeNull();
    expect(windowRange(historyOver([]), '24h')).toBeNull();
  });

  it('collapses to one tick for a single-entry buffer', () => {
    expect(windowRange(history(0), 'run')).toEqual({ minTick: 0, maxTick: 0 });
  });
});

describe('sliceLogs', () => {
  const logs: LogEntry[] = [
    createLog(0, 'simulation', 'info', 'created'),
    createLog(10, 'user', 'info', 'fed'),
    createLog(30, 'nitrogen-cycle', 'warning', 'High ammonia level: 0.2 ppm'),
    createLog(36, 'simulation', 'info', 'hatched', 'eggs-hatched', 4),
  ];

  it('keeps only lines inside the range', () => {
    expect(sliceLogs(logs, { minTick: 12, maxTick: 36 }).map((l) => l.tick)).toEqual([30, 36]);
  });

  it('includes lines exactly on the boundaries', () => {
    expect(sliceLogs(logs, { minTick: 10, maxTick: 30 }).map((l) => l.tick)).toEqual([10, 30]);
  });

  it('returns everything when there is no range', () => {
    expect(sliceLogs(logs, null)).toHaveLength(4);
  });
});
