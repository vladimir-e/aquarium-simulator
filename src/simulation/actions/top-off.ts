import type { SimulationState } from '../tank/state.js';
import { moveTo } from '../tank/acts.js';
import { liters, measured } from '../tank/logging.js';
import { addTapWater } from '../tank/blending.js';
import { done, idle, userLine } from './result.js';
import type { Handled } from './types.js';

/** Top Off: refill the tank to capacity from the tap. */
export function topOff(state: SimulationState): Handled {
  const { capacity } = state.tank;
  const waterLevel = state.resources.water;

  if (waterLevel >= capacity) {
    return idle(state, `Water already at capacity (${capacity}L)`);
  }

  const amountAdded = capacity - waterLevel;

  const filled = { ...addTapWater(state.resources, state.environment, amountAdded), water: capacity };
  const line = userLine(state, measured`Topped off water: +${liters(amountAdded)} to ${liters(capacity)}`);
  return done(moveTo('topOff', state, filled), `Added ${amountAdded.toFixed(1)}L`, [line]);
}
