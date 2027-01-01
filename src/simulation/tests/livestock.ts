import { tankConditions } from '../conditions.js';
import { openLivestock, type LivestockProcessingResult } from '../livestock/index.js';
import type { SimulationState } from '../state.js';

/** The livestock's hour over a planting that stands still, breathing on `oxygen` mg/L, with every effect of it. */
export function livestockHour(state: SimulationState, oxygen = state.resources.oxygen): LivestockProcessingResult {
  const breath = openLivestock(state, tankConditions(state))(oxygen);
  const closed = breath.close(state);
  return { ...closed, effects: [...breath.effects, ...closed.effects] };
}
