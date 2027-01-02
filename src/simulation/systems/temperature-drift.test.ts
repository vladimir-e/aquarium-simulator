import { describe, it, expect } from 'vitest';
import {
  ambientTemperature,
  calculateTemperatureDrift,
  temperatureDrift,
  COOLING_COEFFICIENT,
  ROOM_DAILY_SWING,
  LIGHT_WARMING_PER_PAR,
} from './temperature-drift.js';
import { volumeScale } from '../core/heat.js';
import { createSimulation } from '../create-simulation.js';

describe('calculateTemperatureDrift', () => {
  it('drifts toward room temp when water is warmer', () => {
    const drift = calculateTemperatureDrift(28, 22, 100);

    expect(drift).toBeLessThan(0);
  });

  it('drifts toward room temp when water is cooler', () => {
    const drift = calculateTemperatureDrift(18, 22, 100);

    expect(drift).toBeGreaterThan(0);
  });

  it('returns zero drift when at room temperature', () => {
    const drift = calculateTemperatureDrift(22, 22, 100);

    expect(drift).toBe(0);
  });

  it('drift rate scales with temperature difference', () => {
    const smallDiff = calculateTemperatureDrift(24, 22, 100);
    const largeDiff = calculateTemperatureDrift(30, 22, 100);

    expect(Math.abs(largeDiff)).toBeGreaterThan(Math.abs(smallDiff));
  });

  it('drift rate scales inversely with tank volume', () => {
    const smallTank = calculateTemperatureDrift(28, 22, 50);
    const largeTank = calculateTemperatureDrift(28, 22, 200);

    expect(Math.abs(smallTank)).toBeGreaterThan(Math.abs(largeTank));
  });

  it('does not overshoot room temperature', () => {
    const drift = calculateTemperatureDrift(22.001, 22, 100);

    expect(Math.abs(drift)).toBeLessThanOrEqual(0.001);
  });

  it('cools in proportion to the gap, at the pace of a volume of that size', () => {
    for (const volume of [50, 400]) expect(calculateTemperatureDrift(28, 22, volume)).toBeCloseTo(-COOLING_COEFFICIENT * 6 * volumeScale(volume), 12);
  });
});

describe('temperatureDrift', () => {
  it('returns temperature effect when water is warmer than room', () => {
    const state = createSimulation({
      tankCapacity: 100,
      initialTemperature: 28,
      roomTemperature: 22,
    });

    const effects = temperatureDrift(state);

    expect(effects).toHaveLength(1);
    expect(effects[0].resource).toBe('temperature');
    expect(effects[0].delta).toBeLessThan(0);
    expect(effects[0].cause).toBe('temperature-drift');
  });

  it('returns temperature effect when water is cooler than room', () => {
    const state = createSimulation({
      tankCapacity: 100,
      initialTemperature: 18,
      roomTemperature: 22,
    });

    const effects = temperatureDrift(state);

    expect(effects).toHaveLength(1);
    expect(effects[0].delta).toBeGreaterThan(0);
  });

  it('returns empty array when the water already sits at ambient', () => {
    const cold = createSimulation({ tankCapacity: 100, roomTemperature: 22 });
    const state = createSimulation({
      tankCapacity: 100,
      initialTemperature: ambientTemperature(cold),
      roomTemperature: 22,
    });

    const effects = temperatureDrift(state);

    expect(effects).toHaveLength(0);
  });
});

describe('ambientTemperature', () => {
  const at = (hour: number, light = false): number => {
    const state = createSimulation({
      tankCapacity: 100,
      roomTemperature: 22,
      light: { enabled: light, par: 100, schedule: { startHour: 0, duration: 24 } },
    });
    return ambientTemperature({ ...state, tick: hour });
  };

  it('swings the room around its mean over the day, by its daily swing', () => {
    const temps = Array.from({ length: 24 }, (_, hour) => at(hour));
    const mean = temps.reduce((sum, t) => sum + t, 0) / temps.length;

    expect(mean).toBeCloseTo(22, 10);
    expect(Math.max(...temps) - Math.min(...temps)).toBeCloseTo(2 * ROOM_DAILY_SWING, 1);
  });

  it('adds warming in proportion to the fixture PAR while it is lit', () => {
    expect(at(12, true) - at(12)).toBeCloseTo(100 * LIGHT_WARMING_PER_PAR, 10);
  });
});
