/**
 * Feed action - adds food to the tank.
 */

import type { SimulationState } from '../tank/state.js';
import { moveBy } from '../tank/acts.js';
import { grams, measured } from '../tank/logging.js';
import { STOCKS } from '../tank/resources/index.js';
import { atRecipe } from '../base/organics.js';
import { done, refused, userLine } from './result.js';
import type { FeedAction, Handled } from './types.js';

export function feed(state: SimulationState, action: FeedAction): Handled {
  const { amount } = action;

  if (!Number.isFinite(amount)) {
    return refused(state, 'Feed amount must be a number');
  }

  if (amount <= 0) {
    return refused(state, 'Cannot feed 0 or negative amount');
  }

  return done(moveBy('feed', state, { food: atRecipe(amount) }), `Added ${STOCKS.food.format(amount)} of food`, [
    userLine(state, measured`Fed ${grams(amount)} of food`, 'fed'),
  ]);
}
