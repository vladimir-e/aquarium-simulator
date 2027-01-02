import { describe, it, expect } from 'vitest';
import {
  getLightOutput,
  calculateParAtDepth,
  DEFAULT_LIGHT,
  LIGHT_PAR_OPTIONS,
} from './light.js';
import type { Light } from '../tank/fittings.js';
import { WATER_ATTENUATION_PER_CM } from '../flora/algae/light-loss.js';
import { calculateTankHeight } from '../base/geometry.js';

describe('light equipment', () => {
  describe('LIGHT_PAR_OPTIONS', () => {
    it('offers distinct fixtures in ascending order', () => {
      expect(LIGHT_PAR_OPTIONS).toEqual([...LIGHT_PAR_OPTIONS].sort((a, b) => a - b));
      expect(new Set(LIGHT_PAR_OPTIONS).size).toBe(LIGHT_PAR_OPTIONS.length);
    });

    it('includes the default fixture', () => {
      expect(LIGHT_PAR_OPTIONS).toContain(DEFAULT_LIGHT.par);
    });
  });

  describe('getLightOutput', () => {
    it('returns 0 when light is disabled', () => {
      const light: Light = {
        enabled: false,
        par: 90,
        schedule: { startHour: 8, duration: 10 },
      };

      expect(getLightOutput(light, 10)).toBe(0);
      expect(getLightOutput(light, 0)).toBe(0);
      expect(getLightOutput(light, 23)).toBe(0);
    });

    it('returns the fixture rating when enabled and schedule is active', () => {
      const light: Light = {
        enabled: true,
        par: 150,
        schedule: { startHour: 8, duration: 10 },
      };

      expect(getLightOutput(light, 8)).toBe(150);
      expect(getLightOutput(light, 10)).toBe(150);
      expect(getLightOutput(light, 17)).toBe(150);
    });

    it('returns 0 when enabled but outside schedule', () => {
      const light: Light = {
        enabled: true,
        par: 150,
        schedule: { startHour: 8, duration: 10 },
      };

      expect(getLightOutput(light, 7)).toBe(0);
      expect(getLightOutput(light, 18)).toBe(0);
      expect(getLightOutput(light, 20)).toBe(0);
      expect(getLightOutput(light, 2)).toBe(0);
    });

    it('handles 24-hour duration (always-on)', () => {
      const light: Light = {
        enabled: true,
        par: 50,
        schedule: { startHour: 0, duration: 24 },
      };

      for (let hour = 0; hour < 24; hour++) {
        expect(getLightOutput(light, hour)).toBe(50);
      }
    });

    it('handles midnight wrap-around schedule', () => {
      const light: Light = {
        enabled: true,
        par: 50,
        schedule: { startHour: 22, duration: 8 },
      };

      expect(getLightOutput(light, 22)).toBe(50);
      expect(getLightOutput(light, 23)).toBe(50);
      expect(getLightOutput(light, 0)).toBe(50);
      expect(getLightOutput(light, 2)).toBe(50);
      expect(getLightOutput(light, 5)).toBe(50);

      expect(getLightOutput(light, 6)).toBe(0);
      expect(getLightOutput(light, 10)).toBe(0);
      expect(getLightOutput(light, 21)).toBe(0);
    });

    it('handles short duration schedules', () => {
      const light: Light = {
        enabled: true,
        par: 50,
        schedule: { startHour: 12, duration: 1 },
      };

      expect(getLightOutput(light, 11)).toBe(0);
      expect(getLightOutput(light, 12)).toBe(50);
      expect(getLightOutput(light, 13)).toBe(0);
    });
  });

  describe('calculateParAtDepth', () => {
    const K = WATER_ATTENUATION_PER_CM;

    it('leaves the surface reading untouched at zero depth', () => {
      expect(calculateParAtDepth(90, 0, K)).toBe(90);
    });

    it('returns nothing when the fixture is off, at any depth', () => {
      expect(calculateParAtDepth(0, 42, K)).toBe(0);
    });

    it('falls off monotonically with depth', () => {
      const readings = [0, 10, 20, 40, 80].map((cm) => calculateParAtDepth(100, cm, K));
      for (let i = 1; i < readings.length; i++) {
        expect(readings[i]).toBeLessThan(readings[i - 1]);
      }
    });

    it('scales linearly in the fixture — doubling the fixture doubles the substrate', () => {
      const depth = calculateTankHeight(150);
      expect(calculateParAtDepth(100, depth, K)).toBeCloseTo(
        2 * calculateParAtDepth(50, depth, K),
        10
      );
    });

    it('is Beer–Lambert: stacking two depths equals attenuating through their sum', () => {
      const once = calculateParAtDepth(calculateParAtDepth(100, 20, K), 30, K);
      expect(once).toBeCloseTo(calculateParAtDepth(100, 50, K), 10);
    });

    it('a deeper tank lands less of the same fixture on its substrate', () => {
      const shallow = calculateParAtDepth(90, calculateTankHeight(20), K);
      const deep = calculateParAtDepth(90, calculateTankHeight(300), K);
      expect(deep).toBeLessThan(shallow);
    });

    it('attenuates harder as the coefficient rises', () => {
      const clear = calculateParAtDepth(100, 40, 0.005);
      const murky = calculateParAtDepth(100, 40, 0.02);
      expect(murky).toBeLessThan(clear);
      expect(clear).toBeLessThan(100);
    });
  });
});
