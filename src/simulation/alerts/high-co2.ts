/**
 * High CO₂ alert — fires once when CO₂ crosses the tank's alert line, resets
 * below it.
 */

import type { Alert, AlertResult } from './types.js';
import type { SimulationState } from '../tank/state.js';
import { alertLines } from '../livestock/tolerance.js';
import { ceiled, latch } from './latch.js';

export const highCo2Alert: Alert = {
  id: 'high-co2',

  check(state: SimulationState): AlertResult {
    const co2 = state.resources.co2;
    return latch(
      state,
      'highCo2',
      co2 > alertLines(state).co2,
      'gas-exchange',
      `High CO₂ level: ${ceiled(co2, 1)} mg/L - toxic to livestock`
    );
  },
};
