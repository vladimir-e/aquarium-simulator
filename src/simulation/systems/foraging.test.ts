import { describe, it, expect } from 'vitest';
import { forageShares, serve } from './foraging.js';
import { sum } from '../core/sum.js';
import { LEAN, ofFood, organicsCloseTo } from '../tests/organics.js';
import { NO_ORGANICS, portion, sumOrganics } from '../core/organics.js';

describe('serve', () => {
  it('fills every eater that finds all it has room for while the food lasts', () => {
    expect(serve([{ room: 0.1, share: 1 }, { room: 0.3, share: 1 }], ofFood(5)).map((m) => m.grams)).toEqual([
      expect.closeTo(0.1, 15),
      expect.closeTo(0.3, 15),
    ]);
  });

  it('shares food the quick outrun by their room, at the pool’s composition, and leaves the slow none', () => {
    const pool = portion(LEAN, 0.01);
    const [big, small, slow] = serve([{ room: 1, share: 1 }, { room: 0.25, share: 1 }, { room: 1, share: 0.25 }], pool);
    expect(big.grams / small.grams).toBeCloseTo(4, 12);
    expect(slow.grams).toBe(0);
    expect(sumOrganics(big, small)).toEqual(organicsCloseTo(pool, 15));
  });

  it('never cuts a quick eater’s meal for a slow crowd’s while food is left, nor hands out more than there is', () => {
    for (const food of [1.01, 1.5, 3, 100]) {
      for (const room of [0.1, 10, 1e4]) {
        const [fish, ...snails] = serve([{ room: 1, share: 1 }, { room, share: 0.3 }, { room, share: 0.05 }], ofFood(food));
        expect(fish.grams).toBeCloseTo(1, 12);
        expect(snails[0].grams).toBeGreaterThan(snails[1].grams);
        expect(fish.grams + sum(snails.map(({ grams }) => grams))).toBeLessThanOrEqual(food);
      }
    }
  });

  it('runs smooth as the quick close in on all of it', () => {
    const slow = (room: number): number => serve([{ room, share: 1 }, { room: 5, share: 0.3 }], ofFood(1))[1].grams;
    expect(slow(1 - 1e-9)).toBeCloseTo(slow(1), 8);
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
