/**
 * Dose action - adds fertilizer nutrients to the tank.
 */

import { produce } from 'immer';
import type { SimulationState } from '../state.js';
import { createLog } from '../core/logging.js';
import type { NutrientVector } from '../core/nutrients.js';
import type { ActionResult, DoseAction } from './types.js';

/** Nutrients provided per 1 ml of all-in-one fertilizer, mg. */
// 5ml in 40L: NO3 6.25ppm, PO4 0.625ppm, K 5ppm, Fe 0.125ppm
export const FERTILIZER_FORMULA: NutrientVector = {
  nitrate: 50.0,
  phosphate: 5.0,
  potassium: 40.0,
  iron: 1.0,
};

/**
 * Minimum dose amount (ml)
 */
const MIN_DOSE_ML = 0.1;

/**
 * Maximum dose amount (ml) - prevents accidents
 */
export const MAX_DOSE_ML = 50;

/**
 * Calculate nutrients added for a given dose amount.
 *
 * @param amountMl - Dose amount in milliliters
 * @returns Object with nutrient amounts in mg
 */
export function calculateDoseNutrients(amountMl: number): NutrientVector {
  return {
    nitrate: amountMl * FERTILIZER_FORMULA.nitrate,
    phosphate: amountMl * FERTILIZER_FORMULA.phosphate,
    potassium: amountMl * FERTILIZER_FORMULA.potassium,
    iron: amountMl * FERTILIZER_FORMULA.iron,
  };
}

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
export function dose(state: SimulationState, action: DoseAction): ActionResult {
  const { amountMl } = action;

  if (!Number.isFinite(amountMl)) {
    return {
      state,
      message: 'Dose amount must be a number',
    };
  }

  if (amountMl <= 0) {
    return {
      state,
      message: 'Cannot dose 0 or negative amount',
    };
  }

  if (amountMl < MIN_DOSE_ML) {
    return {
      state,
      message: `Minimum dose is ${MIN_DOSE_ML}ml`,
    };
  }

  if (amountMl > MAX_DOSE_ML) {
    return {
      state,
      message: `Maximum dose is ${MAX_DOSE_ML}ml to prevent accidents`,
    };
  }

  // Calculate nutrients to add
  const nutrients = calculateDoseNutrients(amountMl);

  const newState = produce(state, (draft) => {
    // Add nutrients to resources
    draft.resources.nitrate += nutrients.nitrate;
    draft.resources.phosphate += nutrients.phosphate;
    draft.resources.potassium += nutrients.potassium;
    draft.resources.iron += nutrients.iron;

    // Log the action
    draft.logs.push(
      createLog(
        draft.tick,
        'user',
        'info',
        `Dosed ${amountMl.toFixed(1)}ml fertilizer (+${nutrients.nitrate.toFixed(1)}mg NO3, +${nutrients.phosphate.toFixed(2)}mg PO4, +${nutrients.potassium.toFixed(1)}mg K, +${nutrients.iron.toFixed(2)}mg Fe)`
      )
    );
  });

  return {
    state: newState,
    message: `Dosed ${amountMl.toFixed(1)}ml fertilizer`,
  };
}
