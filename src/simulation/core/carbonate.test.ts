import { describe, it, expect } from 'vitest';
import { carbonateKh, carbonatePh, getPh } from './carbonate.js';
import { CACO3_PER_DEGREE, CACO3_PER_EQUIVALENT } from './chemistry.js';
import { getKhMass } from '../resources/helpers.js';

describe('carbonatePh', () => {
  it('falls as CO₂ rises', () => {
    expect(carbonatePh(30, 4)).toBeLessThan(carbonatePh(10, 4));
    expect(carbonatePh(10, 4)).toBeLessThan(carbonatePh(3, 4));
  });

  it('rises with KH', () => {
    expect(carbonatePh(10, 8)).toBeGreaterThan(carbonatePh(10, 4));
    expect(carbonatePh(10, 4)).toBeGreaterThan(carbonatePh(10, 1));
  });

  it('moves one unit per decade of the CO₂-to-KH ratio, away from the floors', () => {
    expect(carbonatePh(3, 10) - carbonatePh(30, 10)).toBeCloseTo(1, 1);
    expect(carbonatePh(20, 10) - carbonatePh(20, 1)).toBeCloseTo(1, 1);
  });

  it('reads the hobby chart: 3 × KH ppm of CO₂ is neutral', () => {
    expect(carbonatePh(3 * 5, 5)).toBeCloseTo(7, 1);
  });

  it('reads pure water as neutral, and buffered water stripped of CO₂ as its KH in hydroxide', () => {
    expect(carbonatePh(0, 0)).toBeCloseTo(7, 12);
    const dkh = 4;
    const milliequivalents = (dkh * CACO3_PER_DEGREE) / CACO3_PER_EQUIVALENT;
    expect(carbonatePh(0, dkh)).toBeCloseTo(14 + Math.log10(milliequivalents / 1000), 2);
  });

  it('stays finite and continuous at the edges', () => {
    for (const [co2, dkh] of [[0, 0], [4, 0], [0, 4], [100, 0]]) {
      expect(Number.isFinite(carbonatePh(co2, dkh))).toBe(true);
    }
    expect(carbonatePh(4, 0.001) - carbonatePh(4, 0)).toBeLessThan(0.02);
    expect(carbonatePh(4, 0) - carbonatePh(4, -0.001)).toBeLessThan(0.02);
  });

  it('settles unbuffered water where CO₂ alone holds it, half a unit per decade of the gas', () => {
    expect(carbonatePh(3, 0) - carbonatePh(30, 0)).toBeCloseTo(0.5, 1);
  });

  it('reads free acid past the buffer as the protons it is, whatever the CO₂', () => {
    expect(carbonatePh(4, -1) - carbonatePh(4, -10)).toBeCloseTo(1, 2);
    expect(carbonatePh(4, -10)).toBeCloseTo(carbonatePh(30, -10), 2);
  });

  it('stays finite and keeps falling however much acid the water holds', () => {
    let last = carbonatePh(4, 0);
    for (let dkh = -1e-4; dkh >= -1e8; dkh *= 10) {
      const ph = carbonatePh(4, dkh);
      expect(Number.isFinite(ph)).toBe(true);
      expect(ph).toBeLessThan(last);
      last = ph;
    }
  });
});

describe('carbonateKh', () => {
  it('is the inverse of carbonatePh, free acid included', () => {
    for (const [co2, ph] of [[4, 7.5], [25, 6.5], [10, 7], [4, 4.5], [4, 3]]) {
      expect(carbonatePh(co2, carbonateKh(co2, ph))).toBeCloseTo(ph, 10);
    }
  });

  it('goes negative for a pH only free acid reaches', () => {
    expect(carbonateKh(4, 4)).toBeLessThan(0);
  });
});

describe('getPh', () => {
  it('reads KH as a concentration, so the same mass in less water raises pH', () => {
    const kh = getKhMass(3, 100);
    expect(getPh({ co2: 10, kh, water: 50 })).toBeGreaterThan(getPh({ co2: 10, kh, water: 100 }));
  });

  it('survives an empty tank', () => {
    expect(Number.isFinite(getPh({ co2: 10, kh: 500, water: 0 }))).toBe(true);
  });
});
