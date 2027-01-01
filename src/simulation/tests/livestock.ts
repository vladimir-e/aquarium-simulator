import { openLivestock, type LivestockProcessingResult } from '../livestock/index.js';
import type { SimulationState } from '../state.js';

/** The livestock's hour over a planting that stands still, breathing on `oxygen` mg/L. */
export const livestockHour = (state: SimulationState, oxygen = state.resources.oxygen): LivestockProcessingResult =>
  openLivestock(state)(oxygen).settle(state);
