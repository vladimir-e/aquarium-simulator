import type { Action, Equipment, WaterChangeAction } from '../simulation/index.js';

/** The fittings a keeper can switch off. */
export type Device = {
  [K in keyof Equipment]: Equipment[K] extends { enabled: boolean } ? K : never;
}[keyof Equipment];

export type Chore =
  | Action
  /** The day's food as a share of the fish mass standing in the tank. */
  | { type: 'feed'; shareOfStock: number }
  /** A change with water of its own carbonate hardness, dKH, in place of the tap's. */
  | (WaterChangeAction & { tapKh: number })
  /** Every piece of hardscape lifted and set back fresh, every other plant uprooted. */
  | { type: 'rescape' }
  /** A device off, and on again when its hours are up; for good without them. */
  | { type: 'switchOff'; device: Device; hours?: number };

/** A chore done every so many days, or once, on one. Day 1 is a tank's first. */
export type ScheduleEntry = { action: Chore } & ({ every: number } | { on: number });

export type Schedule = ScheduleEntry[];

/** Who looks after a tank: everything they do to it and when, as plain data. */
export interface Keeper {
  schedule: Schedule;
}

export const HOURS_PER_DAY = 24;
export const DAILY = 1;
export const WEEKLY = 7;
export const MONTHLY = 30;

export const TRIM_TARGET = 85;
export const VACUUM_SHARE = 0.15;

/** The evening hour a keeper does the day's chores at. */
export const KEEPER_HOUR = 19;

export const dayOf = (tick: number): number => Math.floor(tick / HOURS_PER_DAY) + 1;

export function isDue(entry: ScheduleEntry, tick: number): boolean {
  if (tick % HOURS_PER_DAY !== KEEPER_HOUR) return false;
  const day = dayOf(tick);
  return 'on' in entry ? entry.on === day : day % entry.every === 0;
}
