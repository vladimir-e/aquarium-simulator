/**
 * Low water alert — fires once when water drops below the level where it
 * starts to harm livestock, resets at or above it.
 */

import type { Alert, AlertResult } from './types.js';
import type { SimulationState } from '../tank/state.js';
import { WATER_LEVEL_STRESS_THRESHOLD } from '../livestock/animal-health.js';
import { floored, latch } from './latch.js';

export const waterLevelAlert: Alert = {
  id: 'water-level-critical',

  check(state: SimulationState): AlertResult {
    const water = state.resources.water;
    const percent = (water / state.tank.capacity) * 100;
    return latch(
      state,
      'waterLevelCritical',
      water > 0 && percent < WATER_LEVEL_STRESS_THRESHOLD,
      'evaporation',
      `Water level low: ${floored(water, 1)}L (${floored(percent, 1)}% of capacity) - livestock take harm under ${WATER_LEVEL_STRESS_THRESHOLD}%`
    );
  },
};
