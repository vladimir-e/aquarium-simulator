/**
 * What a keeper does to the filter's media: rinse them, or replace them. Both
 * reach the colony living on them and the debris they have trapped, which leaves
 * the tank.
 */

import { produce } from 'immer';
import type { SimulationState } from '../state.js';
import { createLog } from '../core/logging.js';
import { openMedia } from '../equipment/index.js';
import type { ActionResult, FilterCleanAction, MediaSwapAction, RinseWater } from './types.js';

/**
 * Share of the media's colony a rinse leaves: tank water knocks the loose film off,
 * tap water's chlorine kills most of the rest. Both set by hand, and the tap's
 * is the trade's lore: chlorine is slow to get into a biofilm, and one keeper's
 * trial at 0.5–2 ppm found nothing lost.
 */
export const RINSE_KEEPS: Record<RinseWater, number> = { tank: 0.9, tap: 0.15 };

/** Share of the trapped debris a rinse washes out, in either water. Set by hand. */
export const RINSE_CLEARS = 0.9;

export const isRinseWater = (name: string | undefined): name is RinseWater =>
  name === 'tank' || name === 'tap';

function handleMedia(state: SimulationState, taken: Parameters<typeof openMedia>[1], message: string): ActionResult {
  return {
    state: produce(state, (draft) => {
      openMedia(draft, taken);
      draft.logs.push(createLog(draft.tick, 'user', 'info', message));
    }),
    message,
  };
}

export function filterClean(state: SimulationState, { water }: FilterCleanAction): ActionResult {
  if (!isRinseWater(water)) return { state, message: 'Media are rinsed in tank or tap water' };
  return handleMedia(state, { biofilm: 1 - RINSE_KEEPS[water], debris: RINSE_CLEARS }, `Rinsed the filter media in ${water} water`);
}

/** Fresh media arrive with no colony on them, so what is swapped out takes its share of it along, and of the debris. */
export function mediaSwap(state: SimulationState, { share = 1 }: MediaSwapAction): ActionResult {
  if (!Number.isFinite(share) || share <= 0 || share > 1) {
    return { state, message: 'A media swap takes a share above 0 and up to 1' };
  }
  return handleMedia(state, { biofilm: share, debris: share }, `Swapped ${Math.round(share * 100)}% of the filter media for fresh`);
}
