import { describe, expect, it } from 'vitest';
import { calculateCo2Saturation, calculateO2Saturation, co2PerLitreOfAir, o2PerLitreOfAir, saturationVapourPressure, vapourDensity } from './gases.js';

describe('gas saturation', () => {
  it.each([
    ['oxygen', calculateO2Saturation],
    ['CO₂', (t: number): number => calculateCo2Saturation(t, 800)],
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

  it('balances a litre of air with about a litre of water’s CO₂ and thirty of its oxygen', () => {
    expect(co2PerLitreOfAir(25)).toBeCloseTo(1.2, 1);
    expect(o2PerLitreOfAir(25)).toBeGreaterThan(25);
    expect(o2PerLitreOfAir(25)).toBeLessThan(40);
  });
});

describe('water vapour', () => {
  it.each([
    [0, 611],
    [20, 2339],
    [30, 4246],
  ])('reads the published vapour pressure at %d °C', (temperature, table) => {
    expect(saturationVapourPressure(temperature) / table).toBeCloseTo(1, 2);
  });

  it('weighs what saturated air holds at 20 °C, 17.3 g a cubic metre', () => {
    expect(vapourDensity(saturationVapourPressure(20), 20)).toBeCloseTo(17.3, 1);
  });
});
