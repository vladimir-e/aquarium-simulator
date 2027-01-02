/**
 * Take the dead out: every body still lying in the tank, whatever it was, with
 * all it has not yet given up to the water.
 */

import { produce } from 'immer';
import type { SimulationState } from '../state.js';
import { moveTo } from '../core/acts.js';
import { createLog } from '../core/logging.js';
import { NO_ORGANICS, isNoFlow } from '../core/organics.js';
import { done, idle } from './result.js';
import type { Handled } from './types.js';

export function removeBodies(state: SimulationState): Handled {
  if (isNoFlow(state.resources.carrion)) return idle(state, 'No body to take out');
  const message = 'Took the dead out';
  const logged = produce(state, (draft) => void draft.logs.push(createLog(draft.tick, 'user', 'info', message)));
  return done(moveTo('removeBodies', logged, { carrion: NO_ORGANICS }), message);
}
