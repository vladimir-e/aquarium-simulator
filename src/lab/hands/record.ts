import type { Chore, Mark } from '../../keeper/index.js';
import type { DeviceId, HandId, LabTank, Reach } from '../terms.js';
import { KEEPERS_OWN, setsDevice, type Filed } from './chores.js';
import { DEVICES, DEVICE_IDS, cutPower, lacksPower, isRunning, restorePower } from './devices.js';
import { HANDS } from './index.js';

export interface Deed {
  tick: number;
  by: 'hand' | 'keeper';
  hand: Filed;
  title: string;
}

const named = (type: Chore['type']): { hand: Filed; title: string } =>
  type in KEEPERS_OWN ? KEEPERS_OWN[type as keyof typeof KEEPERS_OWN] : { hand: type as HandId, title: HANDS[type as HandId].name };

function titleOfSet(set: NonNullable<Mark['set']>): string {
  if (set.event === 'device-set') return setsDevice(set.device, set.changes.some(({ setting, to }) => setting === 'enabled' && !to));
  return (set.event === 'power-cut' ? cutPower : restorePower)(DEVICES[set.device].name);
}

const filed = ({ type, set }: Mark): { hand: Filed; title: string } =>
  set ? { hand: set.device, title: titleOfSet(set) } : named(type);

/** Everything on record as done to a tank, by either, oldest first. */
export function deedsOf({ history, done }: Pick<LabTank, 'history' | 'done'>): Deed[] {
  return [
    ...history.chores.map((mark): Deed => ({ tick: mark.tick, by: 'keeper', ...filed(mark) })),
    ...done.map(({ tick, hand, title }): Deed => ({ tick, by: 'hand', hand, title })),
  ].sort((a, b) => a.tick - b.tick);
}

/** The tick a verb was last done at, by hand or by the keeper; null where the record does not go back to it. */
export const lastDone = (tank: LabTank, hand: HandId): number | null => deedsOf(tank).filter((deed) => deed.hand === hand).at(-1)?.tick ?? null;

type Recorded = Pick<LabTank, 'state' | 'history' | 'done'>;

/** The devices this tank has that stand still: out, or switched off since they ran here, by hand or by the keeper. */
export const stoppedIn = (tank: Recorded): DeviceId[] => {
  const handled = new Set<Filed>(deedsOf(tank).map(({ hand }) => hand));
  return DEVICE_IDS.filter((device) => lacksPower(tank.state, device) || (handled.has(device) && !isRunning(tank.state, device)));
};

/** Whether an act fits a device the tank does not have: one that neither runs nor ever ran here. */
export const isFitting = (tank: Recorded, { hand }: Reach): boolean => {
  const device = DEVICE_IDS.find((each) => each === hand);
  return device !== undefined && !isRunning(tank.state, device) && !stoppedIn(tank).includes(device);
};

export const titleOf = (reach: Reach, tank: Recorded): string => HANDS[reach.hand].title(reach.settings, tank.state, isFitting(tank, reach));
