/**
 * Take the dead out: every body still lying in the tank, whatever it was, with
 * all it has not yet given up to the water.
 */

import type { SimulationState } from '../tank/state.js';
import { moveTo } from '../tank/acts.js';
import { NO_ORGANICS, isNoFlow } from '../base/organics.js';
import { done, idle, userLine } from './result.js';
import type { Handled } from './types.js';

export function removeBodies(state: SimulationState): Handled {
  if (isNoFlow(state.resources.carrion)) return idle(state, 'No body to take out');
  const message = 'Took the dead out';
  return done(moveTo('removeBodies', state, { carrion: NO_ORGANICS }), message, [userLine(state, message)]);
}
