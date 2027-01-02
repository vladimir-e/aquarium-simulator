/**
 * What a keeper does to the filter's media: rinse them, or replace them. Both
 * reach the colony living on them and the debris they have trapped, which leaves
 * the tank.
 */

import type { SimulationState } from '../tank/state.js';
import type { MovingAct } from '../tank/acts.js';
import { openMedia } from './refit.js';
import { done, refused, userLine } from './result.js';
import type { FilterCleanAction, Handled, MediaSwapAction, RinseWater } from './types.js';

/**
 * Share of the media's colony a rinse leaves: tank water knocks the loose film off,
 * tap water's chlorine kills most of the rest. Both set by hand.
 */
export const RINSE_KEEPS: Record<RinseWater, number> = { tank: 0.9, tap: 0.15 };

/** Share of the trapped debris a rinse washes out, in either water. Set by hand. */
export const RINSE_CLEARS = 0.9;

export const isRinseWater = (name: string | undefined): name is RinseWater =>
  name === 'tank' || name === 'tap';

function handleMedia(state: SimulationState, act: MovingAct, taken: Parameters<typeof openMedia>[2], message: string): Handled {
  return done(openMedia(state, act, taken), message, [userLine(state, message)]);
}

export function filterClean(state: SimulationState, { water }: FilterCleanAction): Handled {
  if (!isRinseWater(water)) return refused(state, 'Media are rinsed in tank or tap water');
  return handleMedia(state, 'filterClean', { biofilm: 1 - RINSE_KEEPS[water], debris: RINSE_CLEARS }, `Rinsed the filter media in ${water} water`);
}

/** Fresh media arrive with no colony on them, so what is swapped out takes its share of it along, and of the debris. */
export function mediaSwap(state: SimulationState, { share = 1 }: MediaSwapAction): Handled {
  if (!Number.isFinite(share) || share <= 0 || share > 1) {
    return refused(state, 'A media swap takes a share above 0 and up to 1');
  }
  return handleMedia(state, 'mediaSwap', { biofilm: share, debris: share }, `Swapped ${Math.round(share * 100)}% of the filter media for fresh`);
}
