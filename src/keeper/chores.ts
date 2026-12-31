import {
  applyAction,
  isOvergrown,
  isPlantableSize,
  resetHardscape,
  settlePassiveResources,
  type ActionResult,
  type SimulationState,
  type TunableConfig,
  type WaterChangeAction,
} from '../simulation/index.js';
import { foodIn } from './ration.js';
import { isOutage, type Chore, type Device, type SwitchOff } from './schedule.js';

export interface ChoreResult extends ActionResult {
  /** The tank would not take it. A chore that finds nothing to do is not refused. */
  refused: boolean;
}

function switched(state: SimulationState, device: Device, enabled: boolean, { optics }: TunableConfig): SimulationState {
  const equipment = { ...state.equipment, [device]: { ...state.equipment[device], enabled } };
  return settlePassiveResources({ ...state, equipment }, optics);
}

function switchOff(state: SimulationState, { device, hours }: SwitchOff, config: TunableConfig): ActionResult {
  if (!isOutage(hours)) return { state, message: `The ${device} goes off for whole hours, 1 or more` };
  if (!state.equipment[device].enabled) return { state, message: `The ${device} is not running` };
  return { state: switched(state, device, false, config), message: `Switched the ${device} off` };
}

export function switchOn(state: SimulationState, device: Device, config: TunableConfig): SimulationState {
  return switched(state, device, true, config);
}

const isFedByStock = (chore: Extract<Chore, { type: 'feed' }>): boolean => !('amount' in chore);

function feed(state: SimulationState, chore: Extract<Chore, { type: 'feed' }>, config: TunableConfig): ActionResult {
  return isFedByStock(chore) && state.fish.length === 0
    ? { state, message: 'No fish to feed' }
    : applyAction(state, { type: 'feed', amount: foodIn(chore, state.fish) }, config);
}

function changeWaterAt(
  state: SimulationState,
  { tapKh, ...action }: WaterChangeAction & { tapKh: number },
  config: TunableConfig
): ActionResult {
  if (!Number.isFinite(tapKh) || tapKh < 0) return { state, message: 'Water comes at a hardness of 0 dKH or more' };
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

function thinPlanting(state: SimulationState, config: TunableConfig): ActionResult {
  let next = state;
  while (isOvergrown(next)) {
    const youngest = next.plants.reduce((a, b) => (b.age <= a.age ? b : a));
    next = applyAction(next, { type: 'removePlant', plantId: youngest.id }, config).state;
  }
  const pulled = state.plants.length - next.plants.length;
  return { state: next, message: pulled === 0 ? 'The planting fits its floor' : `Pulled ${pulled} plant(s) to fit the floor` };
}

function perform(state: SimulationState, chore: Chore, config: TunableConfig): ActionResult {
  if (chore.type === 'switchOff') return switchOff(state, chore, config);
  if (chore.type === 'rescape') return rescape(state, config);
  if (chore.type === 'thinPlanting') return thinPlanting(state, config);
  if (chore.type === 'feed') return feed(state, chore, config);
  if ('tapKh' in chore) return changeWaterAt(state, chore, config);
  return applyAction(state, chore, config);
}

/** Whether a chore that left the tank as it was had nothing to do there, rather than being turned down. */
function foundNothing(state: SimulationState, chore: Chore): boolean {
  switch (chore.type) {
    case 'scrubAlgae':
    case 'topOff':
    case 'sellFry':
    case 'removeBodies':
    case 'thinPlanting':
    case 'rescape':
      return true;
    case 'trimPlants':
      return isPlantableSize(chore.targetSize) && (chore.plantId === undefined || state.plants.some(({ id }) => id === chore.plantId));
    case 'feed':
      return state.fish.length === 0 && (('rations' in chore && chore.rations > 0) || ('shareOfStock' in chore && chore.shareOfStock > 0));
    default:
      return false;
  }
}

/** One chore done to a tank. One that changes nothing hands back the same state with the reason. */
export function doChore(state: SimulationState, chore: Chore, config: TunableConfig): ChoreResult {
  const result = perform(state, chore, config);
  return { ...result, refused: result.state === state && !foundNothing(state, chore) };
}
