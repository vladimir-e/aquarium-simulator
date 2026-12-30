import {
  applyAction,
  isOvergrown,
  resetHardscape,
  totalFishMass,
  type ActionResult,
  type SimulationState,
  type TunableConfig,
  type WaterChangeAction,
} from '../simulation/index.js';
import type { Chore, Device } from './schedule.js';

const switched = (state: SimulationState, device: Device, enabled: boolean): SimulationState => ({
  ...state,
  equipment: { ...state.equipment, [device]: { ...state.equipment[device], enabled } },
});

function switchOff(state: SimulationState, device: Device): ActionResult {
  if (!state.equipment[device].enabled) return { state, message: `The ${device} is not running` };
  return { state: switched(state, device, false), message: `Switched the ${device} off` };
}

export function switchOn(state: SimulationState, device: Device): SimulationState {
  return switched(state, device, true);
}

function feedShare(state: SimulationState, shareOfStock: number, config: TunableConfig): ActionResult {
  const amount = totalFishMass(state.fish) * shareOfStock;
  return amount > 0 ? applyAction(state, { type: 'feed', amount }, config) : { state, message: 'No fish to feed' };
}

function changeWaterAt(
  state: SimulationState,
  { tapKh, ...action }: WaterChangeAction & { tapKh: number },
  config: TunableConfig
): ActionResult {
  const { environment } = state;
  const carried = { ...state, environment: { ...environment, tapKh } };
  const { state: changed, message } = applyAction(carried, action, config);
  return { state: changed === carried ? state : { ...changed, environment }, message };
}

function rescape(state: SimulationState, config: TunableConfig): ActionResult {
  const uprooted = state.plants.filter((_, i) => i % 2 === 0);
  const next = uprooted.reduce(
    (scape, plant) => applyAction(scape, { type: 'removePlant', plantId: plant.id }, config).state,
    resetHardscape(state)
  );
  return { state: next, message: next === state ? 'Nothing to rescape' : 'Rescaped the tank' };
}

/** The youngest plants pulled until what is left fits its floor. */
function thinToFloor(state: SimulationState, config: TunableConfig): SimulationState {
  let next = state;
  while (isOvergrown(next)) {
    const youngest = next.plants.reduce((a, b) => (b.age <= a.age ? b : a));
    next = applyAction(next, { type: 'removePlant', plantId: youngest.id }, config).state;
  }
  return next;
}

/** One chore done to a tank. A chore refused hands back the same state with the reason. */
export function doChore(state: SimulationState, chore: Chore, config: TunableConfig): ActionResult {
  if (chore.type === 'switchOff') return switchOff(state, chore.device);
  if (chore.type === 'rescape') return rescape(state, config);
  if ('shareOfStock' in chore) return feedShare(state, chore.shareOfStock, config);
  if ('tapKh' in chore) return changeWaterAt(state, chore, config);
  const result = applyAction(state, chore, config);
  return chore.type === 'trimPlants' ? { ...result, state: thinToFloor(result.state, config) } : result;
}

const ROUTINE: ReadonlySet<Chore['type']> = new Set(['scrubAlgae', 'trimPlants', 'topOff', 'rescape']);

/** Whether finding nothing to do is part of the routine, rather than a chore refused. */
export const isRoutine = (chore: Chore): boolean => ROUTINE.has(chore.type) || 'shareOfStock' in chore;
