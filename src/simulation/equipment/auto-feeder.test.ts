import { describe, it, expect } from 'vitest';
import { deltaOf } from '../tests/effects.js';
import { autoFeederUpdate } from './auto-feeder.js';
import type { AutoFeeder } from '../tank/fittings.js';
import { processEquipment } from './hour.js';
import { createSimulation } from '../create-simulation.js';
import type { SimulationState } from '../tank/state.js';
import { atRecipe } from '../base/organics.js';

function tankAt(tick: number, feeder: Partial<AutoFeeder> = {}): SimulationState {
  return { ...createSimulation({ tankCapacity: 40, autoFeeder: { enabled: true, amount: 0.3, ...feeder } }), tick };
}

describe('autoFeederUpdate', () => {
  it('drops its ration at the scheduled hour, and only then', () => {
    const { startHour } = tankAt(0).equipment.autoFeeder;
    for (let hour = 0; hour < 48; hour++) {
      const effects = autoFeederUpdate(tankAt(hour));
      expect(effects).toEqual(
        hour % 24 === startHour
          ? [{ resource: 'food', delta: atRecipe(0.3), cause: 'auto-feeder' }]
          : []
      );
    }
  });

  it('does nothing when off', () => {
    const { startHour } = tankAt(0).equipment.autoFeeder;
    expect(autoFeederUpdate(tankAt(startHour, { enabled: false }))).toEqual([]);
  });

  it('puts its ration in the water through the equipment pass', () => {
    const state = tankAt(tankAt(0).equipment.autoFeeder.startHour);
    const food = processEquipment(state).filter((e) => e.resource === 'food');
    expect(food.reduce((sum, e) => sum + deltaOf(e), 0)).toBeCloseTo(0.3, 12);
  });
});
