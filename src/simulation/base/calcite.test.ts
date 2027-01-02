import { describe, expect, it } from 'vitest';
import { after, left, WATER, waterOf } from '../tests/calcite.js';
import { calciteDissolved, calciteHour, type CalciteHour } from './calcite.js';
import { calciteSaturation, getPh, type CalciteWater } from './carbonate.js';

/** The hour over this many rocks, with no acid beside them. */
const over = (rocks: number) => (water: CalciteWater): CalciteHour => calciteHour(water, rocks, () => 0);

describe('calcite', () => {
  it('dissolves faster the more acid the water', () => {
    const [mild, sour] = [5, 20].map((co2) => over(1)(waterOf(4, 4, co2)).dissolved);
    expect(sour).toBeGreaterThan(mild!);
    expect(over(1)(waterOf(0)).dissolved).toBeGreaterThan(sour!);
  });

  it('never lifts water past saturation, in an hour or in months, however acid or however many the rocks', () => {
    for (const start of [waterOf(4), waterOf(0), waterOf(-2, 3), waterOf(-2, 0, 30)]) {
      for (const count of [1, 20]) {
        for (const hours of [1, 24 * 90]) {
          expect(calciteSaturation(left(start, over(count), hours))).toBeLessThanOrEqual(1 + 1e-9);
        }
      }
    }
  });

  it('comes to rest saturated, at more hardness where CO₂ holds the water acid', () => {
    const [air, injected] = [4, 30].map((co2) => left(waterOf(1, 1, co2), over(1), 24 * 365));
    expect(calciteSaturation(air!)).toBeCloseTo(1, 3);
    expect(calciteSaturation(injected!)).toBeCloseTo(1, 3);
    expect(injected!.kh).toBeGreaterThan(air!.kh);
  });

  it('dissolves under saturation, rests at it and grows past it, faster the further past, with no jump between', () => {
    const at = (saturation: number, rocks = 1): number => calciteDissolved(rocks, WATER, 8, saturation);
    expect(at(0.5)).toBeGreaterThan(0);
    expect(at(1)).toBeCloseTo(0, 15);
    expect(at(1 + 1e-9)).toBeCloseTo(at(1 - 1e-9), 6);
    expect(at(2)).toBeLessThan(0);
    expect(at(4)).toBeLessThan(at(2));
    expect(at(11, 0) / at(6, 0)).toBeCloseTo(4, 10);
    expect(at(0.5, 0)).toBeCloseTo(0, 15);
  });

  it('dissolves at much one rate in any water a fish lives in, and faster in acid', () => {
    const at = (ph: number): number => calciteDissolved(1, WATER, ph, 0);
    expect(at(6) / at(9)).toBeLessThan(1.5);
    expect(at(4) / at(7)).toBeGreaterThan(10);
  });

  it('grows no slower as pH rises over the same KH and GH', () => {
    const grown = [1.2, 0.3, 0.05, 0.005].map((co2) => {
      const water = waterOf(8, 10, co2);
      return -calciteDissolved(1, 0, getPh(water), calciteSaturation(water));
    });
    expect(grown[0]).toBeGreaterThan(0);
    grown.slice(1).forEach((rate, i) => expect(rate).toBeGreaterThanOrEqual(grown[i]!));
  });

  it('comes out of water past saturation with no rock in it, the faster the higher its pH, never past Ω = 1 in an hour', () => {
    const [air, stripped, bare] = [1.2, 0.1, 0.001].map((co2) => waterOf(12, 14, co2)) as [CalciteWater, CalciteWater, CalciteWater];
    const rates = [air, stripped, bare].map((water) => -over(0)(water).dissolved);
    expect(rates[0]).toBeGreaterThan(0);
    expect(rates[1]).toBeGreaterThan(rates[0]!);
    expect(rates[2]).toBeGreaterThan(rates[1]!);

    const end = after(bare, over(1e5)(bare));
    expect(calciteSaturation(end)).toBeGreaterThanOrEqual(1);
    expect(calciteSaturation(end)).toBeLessThan(2);
    expect(getPh(end)).toBeLessThan(getPh(bare));
  });

  it('leaves water short of saturation alone where there is no rock', () => {
    expect(over(0)(waterOf(4, 4, 20)).dissolved).toBeCloseTo(0, 15);
  });
});
