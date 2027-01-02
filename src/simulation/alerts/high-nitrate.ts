/**
 * High nitrate alert — fires once when nitrate crosses the tank's alert line, resets
 * below it.
 */

import type { Alert, AlertResult } from './types.js';
import type { SimulationState } from '../tank/state.js';
import { getPpm } from '../tank/resources/index.js';
import { alertLines } from '../livestock/tolerance.js';
import { ceiled, latch } from './latch.js';

export const highNitrateAlert: Alert = {
  id: 'high-nitrate',

  check(state: SimulationState): AlertResult {
    const ppm = getPpm(state.resources.nitrate, state.resources.water);
    return latch(
      state,
      'highNitrate',
      ppm > alertLines(state).nitrate,
      'nitrogen-cycle',
      `High nitrate level: ${ceiled(ppm, 1)} ppm - consider water change`
    );
  },
};
