import { tankConditions } from '../conditions.js';
import { close, open, respond, type LivestockProcessingResult } from '../livestock/index.js';
import type { SimulationState } from '../state.js';

/** The livestock's hour over a planting that stands still, breathing on `oxygen` mg/L, with every effect of it. */
export function livestockHour(state: SimulationState, oxygen = state.resources.oxygen): LivestockProcessingResult {
  const opened = open({ state }, tankConditions(state));
  const response = respond(opened, { oxygen });
  const closed = close(state, opened, response);
  return { ...closed, effects: [...response.effects, ...closed.effects] };
}
