import { produce } from 'immer';
import { tankConditions } from '../hour/conditions.js';
import { applyAction, type Action } from '../actions/index.js';
import { COLONY_KEYS, HABITATS, type Nitrifier } from '../tank/resources/index.js';
import type { SimulationState } from '../tank/state.js';
import { colonyQuarters } from '../microbes/nitrifier-quarters.js';

export const times = (count: number, action: Action): Action[] => Array.from({ length: count }, () => action);

/** The tank with these done to it, one after another. */
export function stock(tank: SimulationState, ...actions: Action[]): SimulationState {
  return actions.reduce((state, action) => applyAction(state, action).state, tank);
}

/** The kinds that hold a filter long settled. */
const SETTLED: readonly Nitrifier[] = ['comammox', 'nob'];

/** The tank with both guilds of nitrifiers at a share of what each habitat has room for, as a long-settled one holds them. */
export function colonised(tank: SimulationState, share = 0.1): SimulationState {
  const quarters = colonyQuarters(tank, tankConditions(tank));
  return produce(tank, ({ resources }) => {
    for (const habitat of HABITATS) {
      for (const kind of SETTLED) resources[COLONY_KEYS[habitat][kind]] = share * quarters[habitat].ceiling;
    }
  });
}
