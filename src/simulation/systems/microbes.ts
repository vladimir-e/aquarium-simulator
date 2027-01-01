/**
 * What the microbes do in an hour: the nitrifiers, and the rot. The two share
 * the oxygen the filter's flow brings its media, so one solve settles both.
 */

import type { Effect } from '../core/effects.js';
import type { SimulationState } from '../state.js';
import type { System } from './types.js';
import { decomposition } from './decomposition.js';
import { colonyQuarters, nitrification, nitrifyTank } from './nitrogen-cycle.js';

export const microbialSystem = {
  id: 'microbes',
  tier: 'passive',

  update(state: SimulationState, oxygen: number): Effect[] {
    const quarters = colonyQuarters(state);
    const hour = nitrifyTank(state, oxygen, quarters);
    return [...decomposition(state, oxygen, hour.oxygen.media), ...nitrification(state, hour, quarters)];
  },
} satisfies System;
