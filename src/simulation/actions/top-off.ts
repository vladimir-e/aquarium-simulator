import { produce } from 'immer';
import type { SimulationState } from '../state.js';
import { createLog, liters, measured } from '../core/logging.js';
import { addTapWater } from '../core/blending.js';
import { done, idle } from './result.js';
import type { ActionResult } from './types.js';

/** Top Off: refill the tank to capacity from the tap. */
export function topOff(state: SimulationState): ActionResult {
  const { capacity } = state.tank;
  const waterLevel = state.resources.water;

  // Already at capacity, no action needed
  if (waterLevel >= capacity) {
    return idle(state, `Water already at capacity (${capacity}L)`);
  }

  const amountAdded = capacity - waterLevel;

  const newState = produce(state, (draft) => {
    Object.assign(draft.resources, addTapWater(state.resources, state.environment, amountAdded), { water: capacity });
    draft.logs.push(
      createLog(
        draft.tick,
        'user',
        'info',
        measured`Topped off water: +${liters(amountAdded)} to ${liters(capacity)}`
      )
    );
  });

  return done(newState, `Added ${amountAdded.toFixed(1)}L`);
}
