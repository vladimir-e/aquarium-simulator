/**
 * High nitrite alert — fires once when nitrite crosses the tank's alert line, resets
 * below it.
 */

import type { Alert, AlertResult } from './types.js';
import type { SimulationState } from '../tank/state.js';
import { getPpm } from '../tank/resources/index.js';
import { alertLines } from '../livestock/tolerance.js';
import { ceiled, latch } from './latch.js';

export const highNitriteAlert: Alert = {
  id: 'high-nitrite',

  check(state: SimulationState): AlertResult {
    const ppm = getPpm(state.resources.nitrite, state.resources.water);
    return latch(
      state,
      'highNitrite',
      ppm > alertLines(state).nitrite,
      'nitrogen-cycle',
      `High nitrite level: ${ceiled(ppm, 3)} ppm - toxic to livestock`
    );
  },
};
