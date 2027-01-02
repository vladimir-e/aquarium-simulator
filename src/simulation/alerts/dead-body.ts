/** Dead body alert — fires once when what lies dead in the tank is enough to find, resets once it has rotted, been eaten or been taken out. */

import type { Alert, AlertResult } from './types.js';
import type { SimulationState } from '../tank/state.js';
import { ceiled, latch } from './latch.js';

/** Grams of dry matter in a body a keeper would find: a small tetra's, or a handful of shrimp's. Set by hand. */
export const BODY_LINE = 0.01;

export const deadBodyAlert: Alert = {
  id: 'dead-body',

  check(state: SimulationState): AlertResult {
    const { grams } = state.resources.carrion;
    return latch(state, 'deadBody', grams > BODY_LINE, 'livestock', `Dead in the tank: ${ceiled(grams, 2)} g of bodies - take them out before they rot`);
  },
};
