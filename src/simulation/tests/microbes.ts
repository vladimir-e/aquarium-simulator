import { tankConditions } from '../conditions.js';
import type { Effect } from '../core/effects.js';
import { close, open, respond } from '../systems/microbes.js';
import type { SimulationState } from '../state.js';

/** Every effect of the microbes' hour in a tank standing as it is, breathing on `oxygen` mg/L. */
export function microbesHour(state: SimulationState, oxygen = state.resources.oxygen): Effect[] {
  const opened = open({ state }, tankConditions(state));
  const response = respond(opened, { oxygen, pools: state });
  return [...response.effects, ...close(state, opened, response).effects];
}
