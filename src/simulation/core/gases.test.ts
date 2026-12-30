import { describe, expect, it } from 'vitest';
import { calculateCo2Saturation, calculateO2Saturation } from './gases.js';

describe('gas saturation', () => {
  it.each([
    ['oxygen', calculateO2Saturation],
    ['CO₂', calculateCo2Saturation],
  ])('holds less %s the warmer the water', (_gas, saturation) => {
    const held = [0, 10, 20, 30, 40, 50].map((t) => saturation(t));
    held.slice(1).forEach((level, i) => expect(level).toBeLessThan(held[i]!));
    expect(held.at(-1)).toBeGreaterThan(0);
  });

  it.each([
    [0, 14.62],
    [10, 11.29],
    [20, 9.09],
    [25, 8.26],
    [30, 7.56],
  ])('reads the published oxygen table at %d °C', (temperature, table) => {
    expect(calculateO2Saturation(temperature)).toBeCloseTo(table, 1);
  });

  it('holds CO₂ in proportion to what the air carries', () => {
    expect(calculateCo2Saturation(25, 840)).toBeCloseTo(2 * calculateCo2Saturation(25, 420), 12);
  });
});
