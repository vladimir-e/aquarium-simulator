import type { SimulationState } from '../../index.js';
import { KEEPER_HOUR, lastDue, type Chore } from '../../keeper/index.js';
import { PRESETS, openPreset, type PresetId } from '../../presets/index.js';
import type { DeviceId, HandId, LabTank } from '../terms.js';
import { DEVICES, DEVICE_IDS, isRunning } from './devices.js';
import { HANDS } from './index.js';

export interface Deed {
  tick: number;
  by: 'hand' | 'keeper';
  hand: HandId;
  title: string;
}

type ByName = Exclude<Chore['type'], 'switchOff'>;

const KEEPERS_OWN: Record<Exclude<ByName, HandId>, { hand: HandId; title: string }> = {
  thinPlanting: { hand: 'removePlant', title: 'Pull what overgrows the floor' },
  rescape: { hand: 'placeHardscape', title: 'Rescape the tank' },
};

const named = (type: ByName): { hand: HandId; title: string } =>
  type in KEEPERS_OWN ? KEEPERS_OWN[type as keyof typeof KEEPERS_OWN] : { hand: type as HandId, title: HANDS[type as HandId].name };

const switchedOff = (device: DeviceId): { hand: HandId; title: string } => ({ hand: device, title: `Switch the ${DEVICES[device].name.toLowerCase()} off` });

/** A keeper's mark names the device it switched off only in its message. */
const deviceIn = (message: string): DeviceId => DEVICE_IDS.find((device) => message.split(' ').includes(device))!;

/** Everything recorded as done to a tank since it was opened, by either, oldest first. */
export function deedsOf({ history, done }: Pick<LabTank, 'history' | 'done'>): Deed[] {
  return [
    ...history.chores.map(({ tick, type, message }): Deed => ({
      tick,
      by: 'keeper',
      ...(type === 'switchOff' ? switchedOff(deviceIn(message)) : named(type)),
    })),
    ...done.map(({ tick, hand, title }): Deed => ({ tick, by: 'hand', hand, title })),
  ].sort((a, b) => a.tick - b.tick);
}

const opened = new Map<PresetId, SimulationState>();
function openedAs(id: PresetId): SimulationState {
  const state = opened.get(id) ?? openPreset(id).state;
  opened.set(id, state);
  return state;
}

/** Whether a chore of the life a tank was grown by did something: none of those was refused, but some come round and find nothing to do, and the life keeps no word of it. */
function surelyDid(chore: Chore, { fish }: SimulationState): boolean {
  switch (chore.type) {
    case 'topOff':
    case 'scrubAlgae':
    case 'trimPlants':
    case 'thinPlanting':
    case 'removeBodies':
    case 'sellFry':
    case 'rescape':
      return false;
    case 'feed':
      return 'amount' in chore || fish.length > 0;
    default:
      return true;
  }
}

/** The last hour a hand is known to have been laid on a tank before it was opened. */
function beforeOpening(id: PresetId, hand: HandId): number | null {
  const { life } = PRESETS.find((preset) => preset.id === id)!;
  const grown = openedAs(id);
  const dues = life
    .filter(({ action }) => (action.type === 'switchOff' ? action.device : named(action.type).hand) === hand && surelyDid(action, grown))
    .map((entry) => lastDue(entry, grown.tick - 1, KEEPER_HOUR))
    .filter((tick) => tick !== null);
  return dues.length > 0 ? Math.max(...dues) : null;
}

/** The tick a verb was last done at, by hand or by the keeper; null where nothing says it ever was. */
export function lastDone(id: PresetId, tank: LabTank, hand: HandId): number | null {
  const last = deedsOf(tank).filter((deed) => deed.hand === hand).at(-1);
  if (last) return last.tick;
  const goesBackToOpening = tank.history.ticks[0] === openedAs(id).tick && !tank.done.some((deed) => HANDS[deed.hand].leavesBehind);
  return goesBackToOpening ? beforeOpening(id, hand) : null;
}

/**
 * The devices a tank has, running or not. The engine keeps only whether each
 * runs, so one that is off is told from one never fitted by its having run here:
 * when the tank was opened, or since by hand.
 */
export const fittedTo = (id: PresetId, { state, done }: Pick<LabTank, 'state' | 'done'>): DeviceId[] =>
  DEVICE_IDS.filter((device) => isRunning(state, device) || isRunning(openedAs(id), device) || done.some(({ hand }) => hand === device));
