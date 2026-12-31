import type { Action, Equipment, WaterChangeAction } from '../simulation/index.js';

/** The fittings a keeper can switch off. */
export type Device = {
  [K in keyof Equipment]: Equipment[K] extends { enabled: boolean } ? K : never;
}[keyof Equipment];

/** A device off, and on again when its hours, whole and 1 or more, are up; for good without them. */
export interface SwitchOff {
  type: 'switchOff';
  device: Device;
  hours?: number;
}

export type Chore =
  | Action
  /** So many of the pinches a keeper feeds the fish standing in the tank by eye. */
  | { type: 'feed'; pinches: number }
  /** So many times the day's ration of those fish: what they eat. */
  | { type: 'feed'; rations: number }
  /** The day's food as a share of the fish mass standing in the tank. */
  | { type: 'feed'; shareOfStock: number }
  /** A change with water of its own carbonate hardness, dKH, in place of the tap's. */
  | (WaterChangeAction & { tapKh: number })
  /** The youngest plants pulled until what is left fits its floor. */
  | { type: 'thinPlanting' }
  /** Every piece of hardscape lifted and set back fresh, every other plant uprooted. */
  | { type: 'rescape' }
  | SwitchOff;

/** A chore done on day `from`, a tank's first when left out, and every so many whole days after it, no later than `until`; or once, on one day. */
export type ScheduleEntry = { action: Chore } & ({ every: number; from?: number; until?: number } | { on: number });

export type Schedule = ScheduleEntry[];

/** Who looks after a tank: everything they do to it and when, as plain data. */
export interface Keeper {
  schedule: Schedule;
  /** Hour of the day, 0–23, they do the day's chores at. `KEEPER_HOUR` when left out. */
  hour?: number;
}

export const HOURS_PER_DAY = 24;

/** The evening hour the day's chores are done at by a keeper who names none. */
export const KEEPER_HOUR = 19;

export const dayOf = (tick: number): number => Math.floor(tick / HOURS_PER_DAY) + 1;

/** The last tick, `tick` among them, an entry was due at for a keeper at work at `hour`; null before its first. */
export function lastDue(entry: ScheduleEntry, tick: number, hour: number): number | null {
  const today = dayOf(tick - hour);
  const [first, every, last] = 'on' in entry ? [entry.on, 1, entry.on] : [entry.from ?? 1, entry.every, entry.until ?? Infinity];
  const reached = Math.min(today, last);
  if (reached < first) return null;
  const day = first + Math.floor((reached - first) / every) * every;
  return (day - 1) * HOURS_PER_DAY + hour;
}

export const isDue = (entry: ScheduleEntry, tick: number, hour: number): boolean => lastDue(entry, tick, hour) === tick;

export const isOutage = (hours: number | undefined): boolean => hours === undefined || (Number.isInteger(hours) && hours >= 1);

/** Whether the schedule has a device switched off through the hour `tick` begins. */
export function isOut({ schedule }: Keeper, device: Device, tick: number, hour: number): boolean {
  return schedule.some((entry) => {
    const { action } = entry;
    if (action.type !== 'switchOff' || action.device !== device || !isOutage(action.hours)) return false;
    const since = lastDue(entry, tick, hour);
    return since !== null && tick - since < (action.hours ?? Infinity);
  });
}

export const switchedDevices = ({ schedule }: Keeper): Device[] => [
  ...new Set(schedule.flatMap(({ action }) => (action.type === 'switchOff' ? [action.device] : []))),
];
