import {
  andThen,
  applyAction,
  isOvergrown,
  unmoved,
  type Acted,
  type ActionResult,
  type Plant,
  type SimulationState,
} from '../simulation/index.js';
import { askedOf, foodIn } from './ration.js';
import type { Chore } from './schedule.js';

function feed(state: SimulationState, chore: Extract<Chore, { type: 'feed' }>): ActionResult {
  return !('amount' in chore) && state.fish.length === 0
    ? { ...unmoved(state), outcome: askedOf(chore) > 0 ? 'idle' : 'refused', message: 'No fish to feed' }
    : applyAction(state, { type: 'feed', amount: foodIn(chore, state) });
}

const pull = (state: SimulationState, { id }: Plant): Acted => applyAction(state, { type: 'removePlant', plantId: id });

function rescape(state: SimulationState): ActionResult {
  const uprooted = state.plants.filter((_, i) => i % 2 === 0);
  const next = uprooted.reduce((scape, plant) => andThen(scape, (left) => pull(left, plant)), andThen(unmoved(state), (found) => applyAction(found, { type: 'resetHardscape' })));
  return next.state === state ? { ...unmoved(state), outcome: 'idle', message: 'Nothing to rescape' } : { ...next, outcome: 'done', message: 'Rescaped the tank' };
}

function thinPlanting(state: SimulationState): ActionResult {
  let next = unmoved(state);
  while (isOvergrown(next.state)) {
    const youngest = next.state.plants.reduce((a, b) => (b.age <= a.age ? b : a));
    next = andThen(next, (left) => pull(left, youngest));
  }
  const pulled = state.plants.length - next.state.plants.length;
  return pulled === 0
    ? { ...unmoved(state), outcome: 'idle', message: 'The planting fits its floor' }
    : { ...next, outcome: 'done', message: `Pulled ${pulled} plant(s) to fit the floor` };
}

/** One chore done to a tank. One that changes nothing hands back the same state with the reason. */
export function doChore(state: SimulationState, chore: Chore): ActionResult {
  if (chore.type === 'rescape') return rescape(state);
  if (chore.type === 'thinPlanting') return thinPlanting(state);
  if (chore.type === 'feed') return feed(state, chore);
  return applyAction(state, chore);
}
