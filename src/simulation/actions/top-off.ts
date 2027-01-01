import { produce } from 'immer';
import type { SimulationState } from '../state.js';
import { moveTo } from '../core/acts.js';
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

  const logged = produce(state, (draft) => {
    draft.logs.push(
      createLog(
        draft.tick,
        'user',
        'info',
        measured`Topped off water: +${liters(amountAdded)} to ${liters(capacity)}`
      )
    );
  });

  const filled = { ...addTapWater(state.resources, state.environment, amountAdded), water: capacity };
  return done(moveTo('topOff', logged, filled), `Added ${amountAdded.toFixed(1)}L`);
}
