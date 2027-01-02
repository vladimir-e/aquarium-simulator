import { produce } from 'immer';
import type { SimulationState } from '../state.js';
import { scheduledLightHistory } from '../conditions.js';
import { closeLog } from '../core/tank-log.js';
import type { Action, ActionResult, Handled } from './types.js';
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
import { setDevice, setRoom, setTap } from './settings.js';
import { cutPower } from './cut-power.js';
import { setLogLimit } from './log-limit.js';
import { layBed, liftPiece, placePiece, resetPieces } from './scape.js';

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
export * from './settings.js';
export * from './cut-power.js';
export * from './scape.js';
export * from './log-limit.js';

/**
 * Apply a user action to the simulation state.
 * Actions are applied immediately (do not wait for tick). A tank at hour zero
 * has lived no day yet, so its light history is the schedule the action leaves
 * it on; past it, the history is the hours the tick recorded.
 * Returns new state and result message, with what it moved and what it wrote on
 * the log.
 */
export function applyAction(state: SimulationState, action: Action): ActionResult {
  const result = dispatch(state, action);
  const closed = closeLog(state, result.state, result.faults);
  if (closed.state === state || state.tick > 0) return { ...result, ...closed };
  return { ...result, ...closed, state: produce(closed.state, (draft) => void (draft.lightByHour = scheduledLightHistory(closed.state))) };
}

function dispatch(state: SimulationState, action: Action): Handled {
  // Note: When adding new action types:
  // 1. Add the type to ActionType in types.ts
  // 2. Add a case here - TypeScript will error if missing
  switch (action.type) {
    case 'topOff':
      return topOff(state);
    case 'feed':
      return feed(state, action);
    case 'scrubAlgae':
      return scrubAlgae(state);
    case 'waterChange':
      return waterChange(state, action);
    case 'trimPlants':
      return trimPlants(state, action);
    case 'addPlant':
      return addPlant(state, action);
    case 'removePlant':
      return removePlant(state, action);
    case 'dose':
      return dose(state, action);
    case 'doseAmmonia':
      return doseAmmonia(state, action);
    case 'rootTab':
      return rootTab(state, action);
    case 'filterClean':
      return filterClean(state, action);
    case 'mediaSwap':
      return mediaSwap(state, action);
    case 'addFish':
      return addFish(state, action);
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
    case 'setDevice':
      return setDevice(state, action);
    case 'cutPower':
      return cutPower(state, action);
    case 'setRoom':
      return setRoom(state, action);
    case 'setTap':
      return setTap(state, action);
    case 'placeHardscape':
      return placePiece(state, action);
    case 'liftHardscape':
      return liftPiece(state, action);
    case 'resetHardscape':
      return resetPieces(state);
    case 'layBed':
      return layBed(state, action);
    case 'setLogLimit':
      return setLogLimit(state, action);
  }
}
