import { describe, it, expect } from 'vitest';
import { calculateFloorArea, calculateTankGlassSurface, calculateTankHeight, calculateWaterDepth } from './geometry.js';

describe('tank geometry', () => {
  it('reads the 2:1:1 box the glass surface already assumes', () => {
    expect(calculateTankHeight(8 * 40) / calculateTankHeight(40)).toBeCloseTo(2, 10);
    expect(calculateTankGlassSurface(8 * 40) / calculateTankGlassSurface(40)).toBeCloseTo(4, 3);
  });

  it('floors the 2:1:1 box at twice its depth squared', () => {
    for (const capacity of [20, 150, 300]) {
      expect(calculateFloorArea(capacity)).toBeCloseTo(2 * calculateTankHeight(capacity) ** 2, 9);
    }
  });

  it('stands the water as deep as its share of the box: the full height when full, the floor times the depth the water', () => {
    for (const capacity of [20, 150, 300]) {
      expect(calculateWaterDepth(capacity, capacity)).toBeCloseTo(calculateTankHeight(capacity), 12);
      expect(calculateWaterDepth(capacity, capacity / 2)).toBeCloseTo(calculateTankHeight(capacity) / 2, 12);
      expect((calculateFloorArea(capacity) * calculateWaterDepth(capacity, capacity / 3)) / 1000).toBeCloseTo(capacity / 3, 9);
    }
  });
});
