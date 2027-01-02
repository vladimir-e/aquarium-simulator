import { describe, it, expect } from 'vitest';
import { nitrousAcidFraction } from './acid-base.js';
import { KELVIN } from './kinetics.js';

describe('nitrousAcidFraction', () => {
  it('rises tenfold for each unit the pH falls while nearly all of it is nitrite, to half at its pKa', () => {
    expect(nitrousAcidFraction(6, 25) / nitrousAcidFraction(7, 25)).toBeCloseTo(10, 1);
    const pKa = 2300 / (25 + KELVIN) / Math.LN10;
    expect(nitrousAcidFraction(pKa, 25)).toBeCloseTo(0.5, 12);
  });

  it('falls as the water warms', () => {
    expect(nitrousAcidFraction(6, 30)).toBeLessThan(nitrousAcidFraction(6, 20));
  });
});
