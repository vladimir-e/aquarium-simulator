import { describe, it, expect } from 'vitest';
import { startingTank } from '../sim.js';
import { presetOf } from '../../presets/authoring.js';
import { openPreset } from '../../presets/index.js';

describe('the tank a session starts on', () => {
  it('is the preset as it was grown', () => {
    expect(startingTank('community')).toEqual(openPreset('community').state);
  });

  it('is its kit new and empty when asked for so, or at a size it was never grown at', () => {
    const { tank } = presetOf('community');
    for (const [start, capacity] of [
      [startingTank('community', { empty: true }), tank.tankCapacity],
      [startingTank('community', { capacity: 120 }), 120],
    ] as const) {
      expect([start.tick, start.fish, start.plants, start.resources.surfaceComammox]).toEqual([0, [], [], 0]);
      expect(start.tank.capacity).toBe(capacity);
      expect(start.equipment.filter.type).toBe(tank.filter!.type);
      expect(start.equipment.substrate.type).toBe(tank.substrate!.type);
    }
  });

  it('names the presets there are when asked for one there is not', () => {
    expect(() => startingTank('reef')).toThrow(/Known: bare, starter-kit/);
  });
});
