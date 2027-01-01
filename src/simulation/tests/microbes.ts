import type { Effect } from '../core/effects.js';
import { close, open, respond } from '../systems/microbes.js';
import type { SimulationState } from '../state.js';
import { openedOn } from './open.js';

/** Every effect of the microbes' hour in a tank standing as it is, breathing on `oxygen` mg/L. */
export function microbesHour(state: SimulationState, oxygen = state.resources.oxygen): Effect[] {
  const ready = open(openedOn(state));
  const response = respond(ready, { oxygen, afterBreath: state });
  return [...response.effects, ...close(state, ready, response).effects];
}
