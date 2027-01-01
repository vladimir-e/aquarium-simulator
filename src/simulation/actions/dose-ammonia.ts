/**
 * Bottled ammonia, what a keeper feeds a tank cycling without fish. It is
 * ammonium chloride: the salt's own chloride balances its charge, so it moves
 * no KH.
 */

import { produce } from 'immer';
import type { SimulationState } from '../state.js';
import { land, moveBy } from '../core/acts.js';
import { createLog } from '../core/logging.js';
import { getMassFromPpm } from '../resources/index.js';
import { done, refused } from './result.js';
import type { ActionResult, DoseAmmoniaAction } from './types.js';

export function doseAmmonia(state: SimulationState, { ppm }: DoseAmmoniaAction): ActionResult {
  if (!Number.isFinite(ppm) || ppm <= 0) {
    return refused(state, 'An ammonia dose must be a positive ppm');
  }
  if (state.resources.water <= 0) {
    return refused(state, 'No water to dose');
  }
  const message = `Dosed ammonia: +${Number(ppm.toFixed(2))} ppm`;
  const logged = produce(state, (draft) => void draft.logs.push(createLog(draft.tick, 'user', 'info', message)));
  return done(land(logged, moveBy('doseAmmonia', 'ammonia', getMassFromPpm(ppm, state.resources.water))), message);
}
