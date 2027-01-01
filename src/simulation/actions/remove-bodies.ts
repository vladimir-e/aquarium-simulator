/**
 * Take the dead out: every body still lying in the tank, whatever it was, with
 * all it has not yet given up to the water.
 */

import { produce } from 'immer';
import type { SimulationState } from '../state.js';
import { land, moveBy } from '../core/acts.js';
import { createLog } from '../core/logging.js';
import { scaleOrganics } from '../core/organics.js';
import { done, idle } from './result.js';
import type { ActionResult } from './types.js';

export function removeBodies(state: SimulationState): ActionResult {
  if (state.resources.carrion.grams <= 0) return idle(state, 'No body to take out');
  const message = 'Took the dead out';
  const logged = produce(state, (draft) => void draft.logs.push(createLog(draft.tick, 'user', 'info', message)));
  return done(land(logged, moveBy('removeBodies', 'carrion', scaleOrganics(state.resources.carrion, -1))), message);
}
