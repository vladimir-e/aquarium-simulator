import { describe, it, expect } from 'vitest';
import { forageShares, serve } from './foraging.js';
import { NO_ORGANICS } from '../core/organics.js';
import { sum } from '../core/sum.js';
import { LEAN, ofFood, organicsCloseTo } from '../tests/organics.js';
import { portion, sumOrganics } from '../core/organics.js';

describe('serve', () => {
  it('fills every eater that finds all it has room for while the food lasts', () => {
    expect(serve([{ room: 0.1, share: 1 }, { room: 0.3, share: 1 }], ofFood(5)).map((m) => m.grams)).toEqual([
      expect.closeTo(0.1, 15),
      expect.closeTo(0.3, 15),
    ]);
  });

  it('serves short food in proportion to what each asks, at the pool’s composition, and never more than the pool', () => {
    const pool = portion(LEAN, 0.01);
    const [fish, snails, late] = serve([{ room: 1, share: 1 }, { room: 1, share: 0.25 }, { room: 0, share: 1 }], pool);
    expect(fish.grams / snails.grams).toBeCloseTo(4, 12);
    expect(late.grams).toBe(0);
    const eaten = sumOrganics(fish, snails, late);
    expect(eaten.grams).toBeLessThanOrEqual(pool.grams);
    expect(eaten).toEqual(organicsCloseTo(portion(pool, eaten.grams), 15));
  });

  it('serves the same whoever is named first', () => {
    const [a, b] = [{ room: 0.4, share: 0.7 }, { room: 0.2, share: 0.1 }];
    const pool = ofFood(0.05);
    const [first, second] = serve([a, b], pool);
    const [swappedSecond, swappedFirst] = serve([b, a], pool);
    expect(first.grams).toBeCloseTo(swappedFirst.grams, 15);
    expect(second.grams).toBeCloseTo(swappedSecond.grams, 15);
  });

  it('serves nothing from an empty pool', () => {
    expect(serve([{ room: 1, share: 0 }], NO_ORGANICS)[0].grams).toBe(0);
  });
});

describe('forageShares', () => {
  const half = { film: 2, mulm: 10 };

  it('half-fills a forager on one food at its half-saturation', () => {
    expect(forageShares({ film: 2, mulm: 0 }, half)).toEqual({ film: 0.5, mulm: 0 });
  });

  it('never asks past the room, and asks less of one food the more there is of another', () => {
    const plenty = forageShares({ film: 1e6, mulm: 1e6 }, half);
    expect(sum(Object.values(plenty))).toBeLessThan(1);
    expect(forageShares({ film: 2, mulm: 50 }, half).film).toBeLessThan(0.5);
  });
});
