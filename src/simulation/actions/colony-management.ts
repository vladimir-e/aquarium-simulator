/** Colony management actions — put snails or shrimp in by the head, and pick a share of them out. */

import { produce } from 'immer';
import type { Colony, SimulationState } from '../state.js';
import { unmoved } from '../core/effects.js';
import { createLog } from '../core/logging.js';
import { COLONY_SPECIES_DATA } from '../livestock/colonies/species.js';
import { colonyMass, headCount, joinColonies, scaleColony, stockColony } from '../livestock/colonies/body.js';
import { getMaxFishMass, livestockMass } from './fish-management.js';
import { done, refused } from './result.js';
import type { ActionResult, AddColonyAction, RemoveColonyAction } from './types.js';

export function addColony(state: SimulationState, { species, count }: AddColonyAction): ActionResult {
  if (!Object.hasOwn(COLONY_SPECIES_DATA, species)) return refused(state, `Unknown colony species: ${species}`);
  if (!Number.isInteger(count) || count < 1) return refused(state, 'Animals go in as a whole number, 1 or more');

  const added = stockColony(species, count);
  const ceiling = getMaxFishMass(state.tank.capacity);
  if (livestockMass(state) + colonyMass(added) > ceiling) {
    return refused(state, `Tank at livestock capacity (~${Math.floor(ceiling)}g max)`);
  }

  const message = `Added ${count} ${COLONY_SPECIES_DATA[species].name}`;
  return done(
    unmoved(produce(state, (draft) => {
      const at = draft.colonies.findIndex((colony) => colony.species === species);
      if (at === -1) draft.colonies.push(added);
      else draft.colonies[at] = joinColonies(state.colonies[at], added);
      draft.logs.push(createLog(draft.tick, 'user', 'info', message));
    })),
    message
  );
}

export function removeColony(state: SimulationState, { species, share = 1 }: RemoveColonyAction): ActionResult {
  const colony = state.colonies.find((c) => c.species === species);
  if (colony === undefined) return refused(state, 'No such colony in the tank');
  if (!(share > 0 && share <= 1)) return refused(state, 'A share of a colony is above 0 and up to 1');

  const left = (c: Colony): Colony[] => (c.species !== species ? [c] : share < 1 ? [scaleColony(c, 1 - share)] : []);
  const message = `Removed ${Math.round(share * headCount(colony))} ${COLONY_SPECIES_DATA[species].name}`;
  return done(
    unmoved(produce(state, (draft) => {
      draft.colonies = state.colonies.flatMap(left);
      draft.logs.push(createLog(draft.tick, 'user', 'info', message));
    })),
    message
  );
}
