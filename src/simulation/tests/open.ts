import { tankConditions } from '../hour/conditions.js';
import { unmoved } from '../tank/effects.js';
import type { SimulationState } from '../tank/state.js';
import type { GasHours, Opened } from '../tank/system.js';
import { gasHours } from '../water/gas-exchange.js';

/** The hour opened on a tank standing as it is, under its own air but for the gases `air` names. */
export function openedOn(state: SimulationState, air: Partial<GasHours> = {}): Opened {
  const conditions = tankConditions(state);
  return { tank: { ...unmoved(state), held: [] }, conditions, air: { ...gasHours(state, conditions), ...air } };
}
