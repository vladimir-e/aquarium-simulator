import type { SimulationState } from '../../index.js';
import type { Chore } from '../../keeper/index.js';
import { openPreset, type PresetId } from '../../presets/index.js';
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

/** Everything on record as done to a tank, by either, oldest first. */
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

/** The tick a verb was last done at, by hand or by the keeper; null where the record does not go back to it. */
export const lastDone = (tank: LabTank, hand: HandId): number | null => deedsOf(tank).filter((deed) => deed.hand === hand).at(-1)?.tick ?? null;

/**
 * The devices a tank has, running or not. The engine keeps only whether each
 * runs, so one that is off is told from one never fitted by its having run here:
 * when the tank was opened, or since by hand.
 */
export const fittedTo = (id: PresetId, { state, done }: Pick<LabTank, 'state' | 'done'>): DeviceId[] =>
  DEVICE_IDS.filter((device) => isRunning(state, device) || isRunning(openedAs(id), device) || done.some(({ hand }) => hand === device));
