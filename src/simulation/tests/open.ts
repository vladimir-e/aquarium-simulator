import { tankConditions } from '../conditions.js';
import { unmoved } from '../core/effects.js';
import type { SimulationState } from '../state.js';
import type { Opened } from '../system.js';
import { gasHours, type GasHours } from '../systems/gas-exchange.js';

/** The hour opened on a tank standing as it is, under its own air but for the gases `air` names. */
export function openedOn(state: SimulationState, air: Partial<GasHours> = {}): Opened {
  const conditions = tankConditions(state);
  return { tank: { ...unmoved(state), held: [] }, conditions, air: { ...gasHours(state, conditions), ...air } };
}
