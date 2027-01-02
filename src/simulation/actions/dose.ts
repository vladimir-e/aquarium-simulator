/**
 * Dose action - adds fertilizer nutrients to the tank.
 */

import { produce } from 'immer';
import type { SimulationState } from '../state.js';
import { moveBy } from '../core/acts.js';
import { createLog } from '../core/logging.js';
import { calculateDoseNutrients } from '../core/nutrients.js';
import { done, refused } from './result.js';
import type { DoseAction, Handled } from './types.js';

/**
 * Minimum dose amount (ml)
 */
const MIN_DOSE_ML = 0.1;

/**
 * Maximum dose amount (ml) - prevents accidents
 */
export const MAX_DOSE_ML = 50;

/**
 * Check if dosing is available (needs plants in tank).
 *
 * @param state - Current simulation state
 * @returns Whether dosing is available
 */
export function canDose(state: SimulationState): boolean {
  return state.plants.length > 0;
}

/**
 * Dose: Add fertilizer nutrients to the tank.
 * Adds nutrients according to the all-in-one fertilizer formula.
 *
 * @param state - Current simulation state
 * @param action - Dose action with amount in ml
 * @returns Action result with updated state and message
 */
export function dose(state: SimulationState, action: DoseAction): Handled {
  const { amountMl } = action;

  if (!Number.isFinite(amountMl)) {
    return refused(state, 'Dose amount must be a number');
  }

  if (amountMl <= 0) {
    return refused(state, 'Cannot dose 0 or negative amount');
  }

  if (amountMl < MIN_DOSE_ML) {
    return refused(state, `Minimum dose is ${MIN_DOSE_ML}ml`);
  }

  if (amountMl > MAX_DOSE_ML) {
    return refused(state, `Maximum dose is ${MAX_DOSE_ML}ml to prevent accidents`);
  }

  // Calculate nutrients to add
  const nutrients = calculateDoseNutrients(amountMl);

  const logged = produce(state, (draft) => {
    draft.logs.push(
      createLog(
        draft.tick,
        'user',
        'info',
        `Dosed ${amountMl.toFixed(1)}ml fertilizer (+${nutrients.nitrate.toFixed(1)}mg NO3, +${nutrients.phosphate.toFixed(2)}mg PO4, +${nutrients.potassium.toFixed(1)}mg K, +${nutrients.iron.toFixed(2)}mg Fe)`
      )
    );
  });

  return done(moveBy('dose', logged, nutrients), `Dosed ${amountMl.toFixed(1)}ml fertilizer`);
}
