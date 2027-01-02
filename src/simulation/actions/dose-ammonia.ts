/**
 * Bottled ammonia, what a keeper feeds a tank cycling without fish. It is
 * ammonium chloride: the salt's own chloride balances its charge, so it moves
 * no KH.
 */

import type { SimulationState } from '../tank/state.js';
import { moveBy } from '../tank/acts.js';
import { getMassFromPpm } from '../tank/resources/index.js';
import { done, refused, userLine } from './result.js';
import type { DoseAmmoniaAction, Handled } from './types.js';

export function doseAmmonia(state: SimulationState, { ppm }: DoseAmmoniaAction): Handled {
  if (!Number.isFinite(ppm) || ppm <= 0) {
    return refused(state, 'An ammonia dose must be a positive ppm');
  }
  if (state.resources.water <= 0) {
    return refused(state, 'No water to dose');
  }
  const message = `Dosed ammonia: +${Number(ppm.toFixed(2))} ppm`;
  return done(moveBy('doseAmmonia', state, { ammonia: getMassFromPpm(ppm, state.resources.water) }), message, [userLine(state, message)]);
}
