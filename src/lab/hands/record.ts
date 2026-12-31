import type { Chore } from '../../keeper/index.js';
import { DAY } from '../figures.js';
import { SAMPLE_EVERY } from '../run/sampling.js';
import type { DeviceId, HandId, LabTank, Reach } from '../terms.js';
import { KEEPERS_OWN } from './chores.js';
import { DEVICES, DEVICE_IDS, isRunning, switchOff } from './devices.js';
import { HANDS } from './index.js';

export interface Deed {
  tick: number;
  by: 'hand' | 'keeper';
  hand: HandId;
  title: string;
}

type ByName = Exclude<Chore['type'], 'switchOff'>;

const named = (type: ByName): { hand: HandId; title: string } =>
  type in KEEPERS_OWN ? KEEPERS_OWN[type as keyof typeof KEEPERS_OWN] : { hand: type as HandId, title: HANDS[type as HandId].name };

const switchedOff = (device: DeviceId): { hand: HandId; title: string } => ({ hand: device, title: switchOff(DEVICES[device].name) });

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

/** The tick a verb was last done at, by hand or by the keeper; null where the record does not go back to it. */
export const lastDone = (tank: LabTank, hand: HandId): number | null => deedsOf(tank).filter((deed) => deed.hand === hand).at(-1)?.tick ?? null;

/** The tick a feeder last dropped food at; null where none has in the days on record. */
function feederFed({ state, days }: LabTank): number | null {
  const [, column = []] = Object.entries(days.moved.food.feeds).find(([cause]) => cause.startsWith('auto-feeder')) ?? [];
  const end = days.ticks[column.reduce((last, grams, step) => (grams > 0 ? step : last), -1)];
  if (end === undefined) return null;
  const since = (end - state.equipment.autoFeeder.startHour + DAY) % DAY;
  return since < SAMPLE_EVERY ? end - since : end;
}

/** The tick food last went in at, whoever gave it; null where none has on record. */
export function lastFed(tank: LabTank): number | null {
  const fed = [lastDone(tank, 'feed'), feederFed(tank)].filter((tick) => tick !== null);
  return fed.length > 0 ? Math.max(...fed) : null;
}

type Recorded = Pick<LabTank, 'state' | 'history' | 'done'>;

/** The devices that ran here and were switched off since, by hand or by the keeper. */
export const stoppedIn = (tank: Recorded): DeviceId[] => {
  const handled = new Set(deedsOf(tank).map(({ hand }) => hand));
  return DEVICE_IDS.filter((device) => handled.has(device) && !isRunning(tank.state, device));
};

/** Whether an act fits a device the tank does not have: one that neither runs nor ever ran here. */
export const isFitting = (tank: Recorded, { hand }: Reach): boolean => {
  const device = DEVICE_IDS.find((each) => each === hand);
  return device !== undefined && !isRunning(tank.state, device) && !stoppedIn(tank).includes(device);
};

export const titleOf = (reach: Reach, tank: Recorded): string => HANDS[reach.hand].title(reach.settings, tank.state, isFitting(tank, reach));
