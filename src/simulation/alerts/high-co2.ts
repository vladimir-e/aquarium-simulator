/**
 * High CO₂ alert — fires once when CO₂ crosses `CO2_EDGE`, resets
 * below it.
 */

import type { Alert, AlertResult } from './types.js';
import type { SimulationState } from '../state.js';
import { CO2_EDGE } from '../livestock/tolerance.js';
import { ceiled, latch } from './latch.js';

export const highCo2Alert: Alert = {
  id: 'high-co2',

  check(state: SimulationState): AlertResult {
    const co2 = state.resources.co2;
    return latch(
      state,
      'highCo2',
      co2 > CO2_EDGE,
      'gas-exchange',
      `High CO₂ level: ${ceiled(co2, 1)} mg/L - toxic to fish`
    );
  },
};
