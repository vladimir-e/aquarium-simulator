import { describe, it, expect } from 'vitest';
import { produce } from 'immer';
import { processEquipment } from './hour.js';
import { FERTILIZER_FORMULA } from '../base/nutrients.js';
import { createSimulation } from '../create-simulation.js';

describe('processEquipment', () => {
  it('runs the auto doser at its hour', () => {
    const state = produce(createSimulation({ tankCapacity: 100 }), (draft) => {
      draft.tick = draft.equipment.autoDoser.startHour;
      draft.equipment.autoDoser.enabled = true;
      draft.equipment.autoDoser.doseAmountMl = 2;
    });

    const nitrate = processEquipment(state).find(
      (effect) => effect.cause === 'auto-doser' && effect.resource === 'nitrate'
    );
    expect(nitrate?.delta).toBe(2 * FERTILIZER_FORMULA.nitrate);
  });
});
