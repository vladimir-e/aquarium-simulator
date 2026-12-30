/**
 * What a keeper does to the filter's media: rinse them, or replace them. Both
 * reach the colony living on them and nothing else.
 */

import { produce } from 'immer';
import type { SimulationState } from '../state.js';
import { createLog } from '../core/logging.js';
import { stripMedia } from '../equipment/index.js';
import type { ActionResult, FilterCleanAction, MediaSwapAction, RinseWater } from './types.js';

/** Share of the media's colony a rinse leaves: tank water knocks the loose film off, tap water's chlorine kills most of the rest. */
export const RINSE_KEEPS: Record<RinseWater, number> = { tank: 0.9, tap: 0.15 };

export const isRinseWater = (name: string | undefined): name is RinseWater =>
  name === 'tank' || name === 'tap';

function handleMedia(state: SimulationState, lost: number, message: string): ActionResult {
  return {
    state: produce(state, (draft) => {
      stripMedia(draft, lost);
      draft.logs.push(createLog(draft.tick, 'user', 'info', message));
    }),
    message,
  };
}

export function filterClean(state: SimulationState, { water }: FilterCleanAction): ActionResult {
  if (!isRinseWater(water)) return { state, message: 'Media are rinsed in tank or tap water' };
  return handleMedia(state, 1 - RINSE_KEEPS[water], `Rinsed the filter media in ${water} water`);
}

/** Fresh media arrive with no colony on them, so what is swapped out takes its share along. */
export function mediaSwap(state: SimulationState, { share = 1 }: MediaSwapAction): ActionResult {
  if (!Number.isFinite(share) || share <= 0 || share > 1) {
    return { state, message: 'A media swap takes a share above 0 and up to 1' };
  }
  return handleMedia(state, share, `Swapped ${Math.round(share * 100)}% of the filter media for fresh`);
}
