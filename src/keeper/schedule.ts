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
  /** The day's food as a share of the fish mass standing in the tank. */
  | { type: 'feed'; shareOfStock: number }
  /** A change with water of its own carbonate hardness, dKH, in place of the tap's. */
  | (WaterChangeAction & { tapKh: number })
  /** The youngest plants pulled until what is left fits its floor. */
  | { type: 'thinPlanting' }
  /** Every piece of hardscape lifted and set back fresh, every other plant uprooted. */
  | { type: 'rescape' }
  | SwitchOff;

/** A chore done every so many days, over the days from `from` to `until` where they are given, or once, on one. Day 1 is a tank's first. */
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
function lastDue(entry: ScheduleEntry, tick: number, hour: number): number | null {
  const today = dayOf(tick - hour);
  const [day, first] =
    'on' in entry
      ? [entry.on <= today ? entry.on : 0, 1]
      : [Math.floor(Math.min(today, entry.until ?? Infinity) / entry.every) * entry.every, Math.max(1, entry.from ?? 1)];
  return day >= first ? (day - 1) * HOURS_PER_DAY + hour : null;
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
