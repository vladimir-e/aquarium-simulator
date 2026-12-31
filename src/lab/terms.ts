import type { ActionType, Equipment, SimulationState } from '../index.js';
import type { Chore, History, Keeper } from '../keeper/index.js';
import type { JudgedHour } from './run/day.js';
import type { Days } from './run/days.js';
import type { LastHour } from './run/hour.js';

/** Everything fitted to a tank that has settings of its own. The bed and the scape are built instead. */
export type DeviceId = Exclude<keyof Equipment, 'substrate' | 'hardscape'>;
export type BuildId = 'placeHardscape' | 'liftHardscape' | 'bed' | 'size';
export type VerbId = ActionType | BuildId;
export type HandId = VerbId | DeviceId;

/** A hand held over the tank: what it is about to do, and how. Plain data. */
export interface Reach {
  hand: HandId;
  settings: object;
}

export interface Done extends Reach {
  tick: number;
  title: string;
}

/** A tank someone has open: the tank itself, who looks after it, and what has been recorded of it since it was. */
export interface LabTank {
  state: SimulationState;
  keeper: Keeper;
  /** The keeper's chores the reader does instead. */
  taken: Chore['type'][];
  history: History;
  /** What its last hour moved; null for one no hour has passed over. */
  hour: LastHour | null;
  /** How everyone in it came through its last day, hour by hour. */
  day: JudgedHour[];
  /** What fed and drained each of its stocks over its last days. */
  days: Days;
  /** Everything done to it by hand, oldest first. */
  done: Done[];
}
