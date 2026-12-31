import type { SimulationState } from '../state.js';
import { DEFAULT_CONFIG, type TunableConfig } from '../config/index.js';
import { settlePassiveResources } from '../equipment/index.js';
import type { Action, ActionResult } from './types.js';
import { topOff } from './top-off.js';
import { feed } from './feed.js';
import { scrubAlgae } from './scrub-algae.js';
import { waterChange } from './water-change.js';
import { trimPlants } from './trim-plants.js';
import { addPlant, removePlant } from './plant-management.js';
import { dose } from './dose.js';
import { doseAmmonia } from './dose-ammonia.js';
import { filterClean, mediaSwap } from './filter-media.js';
import { rootTab } from './root-tab.js';
import { addFish, removeFish, sellFry } from './fish-management.js';
import { removeBodies } from './remove-bodies.js';
import { addColony, removeColony } from './colony-management.js';

export * from './types.js';
export * from './top-off.js';
export * from './feed.js';
export * from './scrub-algae.js';
export * from './water-change.js';
export * from './trim-plants.js';
export * from './plant-management.js';
export * from './dose.js';
export * from './dose-ammonia.js';
export * from './root-tab.js';
export * from './filter-media.js';
export * from './fish-management.js';
export * from './remove-bodies.js';
export * from './colony-management.js';

/**
 * Apply a user action to the simulation state.
 * Actions are applied immediately (do not wait for tick), and the passive
 * readings are settled off the tank the action leaves.
 * Returns new state and result message.
 */
export function applyAction(
  state: SimulationState,
  action: Action,
  config: TunableConfig = DEFAULT_CONFIG
): ActionResult {
  const result = dispatch(state, action, config);
  if (result.state === state) return result;
  return { ...result, state: settlePassiveResources(result.state, config.optics) };
}

function dispatch(state: SimulationState, action: Action, config: TunableConfig): ActionResult {
  // Note: When adding new action types:
  // 1. Add the type to ActionType in types.ts
  // 2. Add a case here - TypeScript will error if missing
  switch (action.type) {
    case 'topOff':
      return topOff(state);
    case 'feed':
      return feed(state, action, config);
    case 'scrubAlgae':
      return scrubAlgae(state, config.plants);
    case 'waterChange':
      return waterChange(state, action);
    case 'trimPlants':
      return trimPlants(state, action);
    case 'addPlant':
      return addPlant(state, action, config.plants);
    case 'removePlant':
      return removePlant(state, action);
    case 'dose':
      return dose(state, action, config.nutrients.fertilizerFormula);
    case 'doseAmmonia':
      return doseAmmonia(state, action);
    case 'rootTab':
      return rootTab(state, action, config.nutrients.rootTab);
    case 'filterClean':
      return filterClean(state, action);
    case 'mediaSwap':
      return mediaSwap(state, action);
    case 'addFish':
      return addFish(state, action, config.livestock);
    case 'removeFish':
      return removeFish(state, action);
    case 'removeBodies':
      return removeBodies(state);
    case 'sellFry':
      return sellFry(state);
    case 'addColony':
      return addColony(state, action);
    case 'removeColony':
      return removeColony(state, action);
  }
}
