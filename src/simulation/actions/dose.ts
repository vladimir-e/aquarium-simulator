/**
 * Dose action - adds fertilizer nutrients to the tank.
 */

import type { SimulationState } from '../tank/state.js';
import { moveBy } from '../tank/acts.js';
import { calculateDoseNutrients } from '../base/nutrients.js';
import { done, refused, userLine } from './result.js';
import type { DoseAction, Handled } from './types.js';

const MIN_DOSE_ML = 0.1;
export const MAX_DOSE_ML = 50;

export function canDose(state: SimulationState): boolean {
  return state.plants.length > 0;
}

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

  const nutrients = calculateDoseNutrients(amountMl);

  const message = `Dosed ${amountMl.toFixed(1)}ml fertilizer`;
  const gave = `+${nutrients.nitrate.toFixed(1)}mg NO3, +${nutrients.phosphate.toFixed(2)}mg PO4, +${nutrients.potassium.toFixed(1)}mg K, +${nutrients.iron.toFixed(2)}mg Fe`;
  return done(moveBy('dose', state, nutrients), message, [userLine(state, `${message} (${gave})`)]);
}
