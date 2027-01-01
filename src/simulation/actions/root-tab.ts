/**
 * Root tabs — fertilizer pushed into the bed, where a root feeder draws on it
 * and the rest leaks slowly into the water.
 */

import { produce } from 'immer';
import type { SimulationState } from '../state.js';
import { applyEffects, type Effect } from '../core/effects.js';
import { createLog } from '../core/logging.js';
import type { NutrientVector } from '../core/nutrients.js';
import { BED_NUTRIENT_KEYS, BED_NUTRIENTS } from '../resources/index.js';
import { done, refused } from './result.js';
import type { ActionResult, RootTabAction } from './types.js';

/** mg of each nutrient one root tab pushes into the bed. */
// A gel cap of controlled-release pellets: about 90 mg N, 20 mg P, 200 mg K
// and 10 mg Fe — heavy on potassium and iron beside the water column's
// all-in-one, with nitrogen and phosphorus enough to feed a sword's roots.
export const ROOT_TAB: NutrientVector = {
  nitrate: 400,
  phosphate: 60,
  potassium: 200,
  iron: 10,
};

/** Most tabs one push takes — prevents accidents. */
export const MAX_ROOT_TABS = 10;

/** Whether the tank has a bed to push a tab into. */
export function canRootTab(state: SimulationState): boolean {
  return state.equipment.substrate.type !== 'none';
}

/** Push `count` tabs into the bed, each carrying a `ROOT_TAB` of nutrients. */
export function rootTab(state: SimulationState, action: RootTabAction): ActionResult {
  const { count } = action;

  if (!Number.isInteger(count) || count < 1) {
    return refused(state, 'Root tabs go in whole: push 1 or more');
  }
  if (count > MAX_ROOT_TABS) {
    return refused(state, `Maximum is ${MAX_ROOT_TABS} tabs at once to prevent accidents`);
  }
  if (!canRootTab(state)) {
    return refused(state, 'No bed to push a root tab into');
  }

  const tabs = `${count} root tab${count === 1 ? '' : 's'}`;
  const newState = produce(state, (draft) => {
    draft.logs.push(createLog(draft.tick, 'user', 'info', `Pushed ${tabs} into the bed`));
  });

  const effects = BED_NUTRIENT_KEYS.map(
    (stock): Effect => ({ tier: 'active', resource: stock, delta: count * ROOT_TAB[BED_NUTRIENTS[stock]], cause: 'keeper' })
  );
  return done(applyEffects(newState, effects), `Pushed ${tabs}`);
}
