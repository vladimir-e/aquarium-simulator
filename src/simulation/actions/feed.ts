/**
 * Feed action - adds food to the tank.
 */

import { produce } from 'immer';
import type { SimulationState } from '../state.js';
import { createLog, grams, measured } from '../core/logging.js';
import { FoodResource } from '../resources/index.js';
import { addOrganics, atRecipe, type RecipeConfig } from '../core/organics.js';
import type { ActionResult, FeedAction } from './types.js';

export function feed(state: SimulationState, action: FeedAction, config: RecipeConfig): ActionResult {
  const { amount } = action;

  if (!Number.isFinite(amount)) {
    return {
      state,
      message: 'Feed amount must be a number',
    };
  }

  if (amount <= 0) {
    return {
      state,
      message: 'Cannot feed 0 or negative amount',
    };
  }

  const newState = produce(state, (draft) => {
    draft.resources.food = addOrganics(draft.resources.food, atRecipe(amount, config));
    draft.logs.push(createLog(draft.tick, 'user', 'info', measured`Fed ${grams(amount)} of food`, 'fed'));
  });

  return {
    state: newState,
    message: `Added ${amount.toFixed(FoodResource.precision)}g of food`,
  };
}
