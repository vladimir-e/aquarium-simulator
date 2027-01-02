import { describe, it, expect } from 'vitest';
import {
  calculateHeatingRate,
  heaterUpdate,
} from './heater.js';
import { createSimulation } from '../create-simulation.js';
import { volumeScale } from '../base/heat.js';

describe('calculateHeatingRate', () => {
  it('warms in proportion to its watts per litre, at the pace of a volume of that size', () => {
    const scaled = (wattage: number, volume: number): number => calculateHeatingRate(wattage, volume) / ((wattage / volume) * volumeScale(volume));
    for (const [wattage, volume] of [[100, 50], [300, 50], [100, 400]] as const) expect(scaled(wattage, volume)).toBeCloseTo(1, 12);
  });

  describe('edge cases', () => {
    it('returns 0 for zero volume', () => {
      const rate = calculateHeatingRate(100, 0);

      expect(rate).toBe(0);
    });

    it('returns 0 for zero wattage', () => {
      const rate = calculateHeatingRate(0, 100);

      expect(rate).toBe(0);
    });
  });
});

describe('heaterUpdate', () => {
  it('heats water when below target and enabled', () => {
    const state = createSimulation({
      tankCapacity: 100,
      initialTemperature: 22,
      roomTemperature: 20,
      heater: { enabled: true, targetTemperature: 25, wattage: 100 },
    });

    const effects = heaterUpdate(state);

    expect(effects).toHaveLength(1);
    expect(effects[0].resource).toBe('temperature');
    expect(effects[0].delta).toBeGreaterThan(0);
    expect(effects[0].cause).toBe('heater');
  });

  it('stops heating at target temperature', () => {
    const state = createSimulation({
      tankCapacity: 100,
      initialTemperature: 25,
      roomTemperature: 20,
      heater: { enabled: true, targetTemperature: 25, wattage: 100 },
    });

    const effects = heaterUpdate(state);

    expect(effects).toHaveLength(0);
  });

  it('does nothing when disabled', () => {
    const state = createSimulation({
      tankCapacity: 100,
      initialTemperature: 20,
      roomTemperature: 20,
      heater: { enabled: false, targetTemperature: 25, wattage: 100 },
    });

    const effects = heaterUpdate(state);

    expect(effects).toHaveLength(0);
  });

  it('does not overshoot target temperature', () => {
    const state = createSimulation({
      tankCapacity: 100,
      initialTemperature: 24.9,
      roomTemperature: 20,
      heater: { enabled: true, targetTemperature: 25, wattage: 1000 },
    });

    const effects = heaterUpdate(state);

    expect(effects[0].delta).toBeCloseTo(0.1, 4);
  });

  describe('edge cases', () => {
    it('moves nothing with no water to heat', () => {
      const state = createSimulation({
        tankCapacity: 100,
        initialTemperature: 22,
        roomTemperature: 20,
        heater: { enabled: true, targetTemperature: 25, wattage: 100 },
      });
      const emptyState = {
        ...state,
        resources: { ...state.resources, water: 0 },
      };

      expect(heaterUpdate(emptyState)).toEqual([]);
    });

    it('handles very large wattage without numerical overflow', () => {
      const state = createSimulation({
        tankCapacity: 100,
        initialTemperature: 22,
        roomTemperature: 20,
        heater: { enabled: true, targetTemperature: 30, wattage: 100000 },
      });

      const effects = heaterUpdate(state);

      expect(effects).toHaveLength(1);
      expect(effects[0].delta).toBe(8);
      expect(Number.isFinite(effects[0].delta)).toBe(true);
    });
  });
});
