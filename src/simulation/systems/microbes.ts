/**
 * What the microbes do in an hour: the nitrifiers, and the rot. The two share
 * the oxygen the filter's flow brings its media, so one solve settles both.
 */

import type { Effect } from '../core/effects.js';
import type { Conditions } from '../conditions.js';
import type { SimulationState } from '../state.js';
import { decomposition } from './decomposition.js';
import { colonyQuarters, nitrification, nitrifyTank } from './nitrogen-cycle.js';

/** Breathing on `oxygen` mg/L. */
export function microbes(state: SimulationState, conditions: Conditions, oxygen: number): Effect[] {
  const quarters = colonyQuarters(state, conditions);
  const hour = nitrifyTank(state, conditions, oxygen, quarters);
  return [...decomposition(state, conditions, oxygen, hour.oxygen.media), ...nitrification(state, hour, quarters)];
}
