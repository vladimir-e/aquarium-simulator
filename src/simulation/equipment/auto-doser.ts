/**
 * Auto doser — meters a set dose of fertiliser into the water once a day, at its hour.
 */

import { getHourOfDay } from '../core/clock.js';
import type { Effect } from '../core/effects.js';
import { calculateDoseNutrients, NUTRIENTS } from '../core/nutrients.js';
import type { SimulationState } from '../state.js';
import { isPowered, type Powered } from './power.js';

export interface AutoDoser extends Powered {
  /** Dose amount in milliliters */
  doseAmountMl: number;
  /** Hour of the day it doses at, 0–23. */
  startHour: number;
}

export const DEFAULT_AUTO_DOSER: AutoDoser = {
  enabled: false,
  doseAmountMl: 2.0,
  startHour: 8,
};

/** Available dose amount options (ml). */
export const DOSE_AMOUNT_OPTIONS = [0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 4.0, 5.0, 7.5, 10.0] as const;

export type DoseAmount = (typeof DOSE_AMOUNT_OPTIONS)[number];

export function autoDoserUpdate(state: SimulationState): Effect[] {
  const { autoDoser } = state.equipment;
  if (!isPowered(autoDoser) || getHourOfDay(state) !== autoDoser.startHour) return [];
  const dose = calculateDoseNutrients(autoDoser.doseAmountMl);
  return NUTRIENTS.map((nutrient) => ({ resource: nutrient, delta: dose[nutrient], cause: 'auto-doser' }));
}
