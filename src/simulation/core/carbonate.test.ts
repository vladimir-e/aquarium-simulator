import { describe, it, expect } from 'vitest';
import {
  activityCoefficient,
  boundCarbon,
  calciteSaturation,
  carbonateKh,
  carbonatePh,
  CO2_PER_DEGREE,
  getPh,
  inorganicCarbon,
  ionicStrength,
} from './carbonate.js';
import { CACO3_PER_DEGREE, CACO3_PER_EQUIVALENT, MW_CACO3 } from './chemistry.js';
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
    for (const [co2, ph] of [[4, 7.5], [25, 6.5], [10, 7], [4, 4.5], [4, 3], [0.1, 9.5], [0.001, 10.8]]) {
      expect(carbonatePh(co2, carbonateKh(co2, ph))).toBeCloseTo(ph, 10);
    }
  });

  it('goes negative for a pH only free acid reaches', () => {
    expect(carbonateKh(4, 4)).toBeLessThan(0);
  });
});

describe('inorganicCarbon', () => {
  it('balances the charge: bicarbonate and twice the carbonate are the KH, where hydroxide and protons are few', () => {
    for (const co2 of [0.3, 3, 30]) {
      const { bicarbonate, carbonate } = inorganicCarbon(co2, 6);
      expect((bicarbonate + 2 * carbonate) / CO2_PER_DEGREE / 6).toBeCloseTo(1, 2);
    }
  });

  it('stands as much carbonate as bicarbonate at pH 10.33, and a tenth a unit lower', () => {
    for (const [ph, share] of [[10.33, 1], [9.33, 0.1]] as const) {
      const { bicarbonate, carbonate } = inorganicCarbon(0.01, carbonateKh(0.01, ph));
      expect(carbonate / bicarbonate).toBeCloseTo(share, 9);
    }
  });

  it('holds more carbon the more CO₂ stands with it, and none without', () => {
    const levels = [0, 1e-4, 0.01, 1, 100].map((co2) => boundCarbon(co2, 5));
    expect(levels[0]).toBe(0);
    levels.slice(1).forEach((held, i) => expect(held).toBeGreaterThan(levels[i]!));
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

describe('calciteSaturation', () => {
  const omega = (dkh: number, dgh: number, co2 = 1.2): number =>
    calciteSaturation({ co2, kh: getKhMass(dkh, 100), gh: getKhMass(dgh, 100), water: 100 });

  it('weakens an ion the more salt the water holds and the more charge it carries, and leaves pure water’s alone', () => {
    expect(activityCoefficient(2, 0)).toBe(1);
    expect(activityCoefficient(1, 0.01)).toBeLessThan(activityCoefficient(1, 0.001));
    expect(Math.log(activityCoefficient(2, 0.01))).toBeCloseTo(4 * Math.log(activityCoefficient(1, 0.01)), 12);
  });

  it('stays finite and weak in brine', () => {
    expect(activityCoefficient(2, 5)).toBe(activityCoefficient(2, 0.5));
    expect(activityCoefficient(2, 5)).toBeLessThan(1);
  });

  it('counts the ionic strength of a pure calcium bicarbonate water as its ions', () => {
    const moles = 1e-3;
    const caco3 = moles * MW_CACO3 * 1000;
    expect(ionicStrength(caco3, caco3)).toBeCloseTo((4 * moles + 2 * moles) / 2, 12);
  });

  it('rises with hardness, alkalinity and lost CO₂, by less than the hardness does', () => {
    expect(omega(4, 12)).toBeGreaterThan(omega(4, 6));
    expect(omega(4, 12)).toBeLessThan(2 * omega(4, 6));
    expect(omega(8, 6)).toBeGreaterThan(omega(4, 6));
    expect(omega(4, 6, 0.3)).toBeGreaterThan(omega(4, 6));
    expect(omega(4, 0)).toBe(0);
  });

  it('stands near 1 in water at rest on calcite under outdoor air: a milliequivalent of alkalinity on half a millimole of calcium, a fifth low for the hobby chart’s pK₁ of 6.28', () => {
    const dkh = CACO3_PER_EQUIVALENT / CACO3_PER_DEGREE;
    const co2 = 0.034 * 10 ** -3.4 * 44010;
    const outdoors = omega(dkh, dkh / 0.75, co2);
    expect(outdoors).toBeGreaterThan(0.7);
    expect(outdoors).toBeLessThan(1.3);
  });
});
