/**
 * Feed action - adds food to the tank.
 */

import { produce } from 'immer';
import type { SimulationState } from '../state.js';
import { land, moveBy } from '../core/acts.js';
import { createLog, grams, measured } from '../core/logging.js';
import { STOCKS } from '../resources/index.js';
import { atRecipe } from '../core/organics.js';
import { done, refused } from './result.js';
import type { ActionResult, FeedAction } from './types.js';

export function feed(state: SimulationState, action: FeedAction): ActionResult {
  const { amount } = action;

  if (!Number.isFinite(amount)) {
    return refused(state, 'Feed amount must be a number');
  }

  if (amount <= 0) {
    return refused(state, 'Cannot feed 0 or negative amount');
  }

  const logged = produce(state, (draft) => {
    draft.logs.push(createLog(draft.tick, 'user', 'info', measured`Fed ${grams(amount)} of food`, 'fed'));
  });

  return done(land(logged, moveBy('feed', 'food', atRecipe(amount))), `Added ${STOCKS.food.format(amount)} of food`);
}
