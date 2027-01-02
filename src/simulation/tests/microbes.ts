import type { Effect } from '../tank/effects.js';
import { close, open, respond } from '../microbes/index.js';
import type { SimulationState } from '../tank/state.js';
import { openedOn } from './open.js';

/** Every effect of the microbes' hour in a tank standing as it is, breathing on `oxygen` mg/L. */
export function microbesHour(state: SimulationState, oxygen = state.resources.oxygen): Effect[] {
  const ready = open(openedOn(state));
  const response = respond(ready, { oxygen, afterBreath: state });
  return [...response.effects, ...close(state, ready, response).effects];
}
