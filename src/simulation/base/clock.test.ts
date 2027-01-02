import { describe, it, expect } from 'vitest';
import { getHourOfDay } from './clock.js';
import { createSimulation } from '../create-simulation.js';

describe('getHourOfDay', () => {
  it.each([
    [0, 0],
    [12, 12],
    [23, 23],
    [24, 0],
    [50, 2],
  ])('reads tick %d as hour %d', (at, hour) => {
    expect(getHourOfDay({ ...createSimulation({ tankCapacity: 100 }), tick: at })).toBe(hour);
  });
});
