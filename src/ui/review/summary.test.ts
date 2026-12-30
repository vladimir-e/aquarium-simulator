import { describe, it, expect } from 'vitest';
import { runLength, runTallies } from './summary';
import type { Tallies } from '../../keeper/index.js';

const RUN: Tallies = {
  hours: 1622,
  deaths: 2,
  births: 18,
  alerts: 6,
  waterChangedL: 340,
  foodFedG: 12.34,
};

describe('runTallies', () => {
  it('reads each tally straight off the run', () => {
    const tallies = runTallies(RUN, 'metric');
    expect([tallies.deaths.value, tallies.births.value, tallies.alerts.value]).toEqual(['2', '18', '6']);
  });

  it('states the water changed in the reader’s own units', () => {
    expect(runTallies(RUN, 'metric').water.value).toBe('340 L');
    expect(runTallies(RUN, 'imperial').water.value).toBe('90 gal');
  });

  it('states the food put in by hand in grams', () => {
    expect(runTallies(RUN, 'imperial').food.value).toBe('12.3 g');
  });
});

describe('runLength', () => {
  it('states the run in ticks and as elapsed time', () => {
    expect(runLength(RUN)).toBe('1622 ticks · 67d 14h');
    expect(runLength({ ...RUN, hours: 1 })).toBe('1 tick · 1h');
  });

  it('says zero rather than an elapsed time of nothing', () => {
    expect(runLength({ ...RUN, hours: 0 })).toBe('0 ticks');
  });
});
