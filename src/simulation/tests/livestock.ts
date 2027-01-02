import { close, open, respond, type LivestockProcessingResult } from '../livestock/index.js';
import type { SimulationState } from '../tank/state.js';
import { openedOn } from './open.js';

/** The livestock's hour over a planting that stands still, breathing on `oxygen` mg/L, with every effect of it. */
export function livestockHour(state: SimulationState, oxygen = state.resources.oxygen): LivestockProcessingResult {
  const ready = open(openedOn(state));
  const response = respond(ready, { oxygen });
  const closed = close(state, ready, response);
  return { ...closed, effects: [...response.effects, ...closed.effects] };
}
