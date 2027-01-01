import {
  applyAction,
  isOvergrown,
  type ActionResult,
  type SimulationState,
} from '../simulation/index.js';
import { askedOf, foodIn } from './ration.js';
import { isOutage, type Chore, type Device, type SwitchOff } from './schedule.js';

/** A device off already is not one the tank runs, so there is nothing for an outage to take away. */
function switchOff(state: SimulationState, { device, hours }: SwitchOff): ActionResult {
  if (!isOutage(hours)) return { state, outcome: 'refused', message: `The ${device} goes off for whole hours, 1 or more` };
  const result = applyAction(state, { type: 'setDevice', device, settings: { enabled: false } });
  return result.outcome === 'idle' ? { ...result, outcome: 'refused' } : result;
}

export const switchOn = (state: SimulationState, device: Device): SimulationState =>
  applyAction(state, { type: 'setDevice', device, settings: { enabled: true } }).state;

function feed(state: SimulationState, chore: Extract<Chore, { type: 'feed' }>): ActionResult {
  return !('amount' in chore) && state.fish.length === 0
    ? { state, outcome: askedOf(chore) > 0 ? 'idle' : 'refused', message: 'No fish to feed' }
    : applyAction(state, { type: 'feed', amount: foodIn(chore, state) });
}

function rescape(state: SimulationState): ActionResult {
  const uprooted = state.plants.filter((_, i) => i % 2 === 0);
  const next = uprooted.reduce(
    (scape, plant) => applyAction(scape, { type: 'removePlant', plantId: plant.id }).state,
    applyAction(state, { type: 'resetHardscape' }).state
  );
  return next === state ? { state, outcome: 'idle', message: 'Nothing to rescape' } : { state: next, outcome: 'done', message: 'Rescaped the tank' };
}

function thinPlanting(state: SimulationState): ActionResult {
  let next = state;
  while (isOvergrown(next)) {
    const youngest = next.plants.reduce((a, b) => (b.age <= a.age ? b : a));
    next = applyAction(next, { type: 'removePlant', plantId: youngest.id }).state;
  }
  const pulled = state.plants.length - next.plants.length;
  return pulled === 0
    ? { state, outcome: 'idle', message: 'The planting fits its floor' }
    : { state: next, outcome: 'done', message: `Pulled ${pulled} plant(s) to fit the floor` };
}

/** One chore done to a tank. One that changes nothing hands back the same state with the reason. */
export function doChore(state: SimulationState, chore: Chore): ActionResult {
  if (chore.type === 'switchOff') return switchOff(state, chore);
  if (chore.type === 'rescape') return rescape(state);
  if (chore.type === 'thinPlanting') return thinPlanting(state);
  if (chore.type === 'feed') return feed(state, chore);
  return applyAction(state, chore);
}
