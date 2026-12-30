import {
  applyAction,
  isOvergrown,
  isRinseWater,
  MAX_DOSE_ML,
  MAX_ROOT_TABS,
  resetHardscape,
  totalFishMass,
  type Action,
  type ActionResult,
  type SimulationState,
} from '../../simulation/index.js';
import type { TunableConfig } from '../../simulation/config/index.js';

export type Chore = Action | { type: 'feed'; shareOfStock: number };

/** A chore done every so many days, or once, on one. */
export type ScheduleEntry = { action: Chore } & ({ every: number } | { on: number });

export type Schedule = ScheduleEntry[];

export const DAILY = 1;
export const WEEKLY = 7;
export const MONTHLY = 30;
export const TRIM_TARGET = 85;
export const VACUUM_SHARE = 0.15;

/** Mid-afternoon, lights on — when a keeper reaches for the test kit, before the day's chores. */
export const SAMPLE_HOUR = 14;
export const KEEPER_HOUR = 19;

export const dayOf = (tick: number): number => Math.floor(tick / 24) + 1;

function toAction(chore: Chore, state: SimulationState): Action | null {
  if (!('shareOfStock' in chore)) return chore;
  const amount = totalFishMass(state.fish) * chore.shareOfStock;
  return amount > 0 ? { type: 'feed', amount } : null;
}

export function isKeeperHourOf(day: number, tick: number): boolean {
  return tick % 24 === KEEPER_HOUR && dayOf(tick) === day;
}

/** A keeper rearranging the scape: every piece of hardscape lifted and set back fresh, every other plant uprooted. */
export function rescapeTank(state: SimulationState, config: TunableConfig): SimulationState {
  let next = resetHardscape(state);
  state.plants.forEach((plant, i) => {
    if (i % 2 === 0) next = applyAction(next, { type: 'removePlant', plantId: plant.id }, config).state;
  });
  return next;
}

export interface RescueChange {
  day: number;
  share: number;
  /** Carbonate hardness of the water it is made with, dKH. */
  tapKh: number;
}

/** A keeper rescuing a neglected tank: one water change with water of another hardness than the tap's. */
export function rescueTank(state: SimulationState, { share, tapKh }: RescueChange, config: TunableConfig): ActionResult {
  const { environment } = state;
  const carried = { ...state, environment: { ...environment, tapKh } };
  const { state: changed, message } = applyAction(carried, { type: 'waterChange', amount: share }, config);
  return { state: changed === carried ? state : { ...changed, environment }, message };
}

/** A heater that has failed: its water drifts to the room from here. */
export function failHeater(state: SimulationState): SimulationState {
  const { equipment } = state;
  return { ...state, equipment: { ...equipment, heater: { ...equipment.heater, enabled: false } } };
}

export interface FilterOutage {
  day: number;
  hours: number;
}

/** A filter left off from the keeper's hour of its day, and switched back on when its hours are up. */
export function runOutage(state: SimulationState, { day, hours }: FilterOutage): SimulationState {
  const { equipment } = state;
  const off = (day - 1) * 24 + KEEPER_HOUR;
  if (state.tick !== off && state.tick !== off + hours) return state;
  return { ...state, equipment: { ...equipment, filter: { ...equipment.filter, enabled: state.tick !== off } } };
}

export interface Blackout {
  day: number;
  days: number;
}

/** A light left off from the keeper's hour of its day, and switched back on when its days are up. */
export function runBlackout(state: SimulationState, { day, days }: Blackout): SimulationState {
  const { equipment } = state;
  const off = (day - 1) * 24 + KEEPER_HOUR;
  if (state.tick !== off && state.tick !== off + days * 24) return state;
  return { ...state, equipment: { ...equipment, light: { ...equipment.light, enabled: state.tick !== off } } };
}

/**
 * A keeper thinning a planting that has outgrown its floor: the youngest
 * plants come out until what is left fits.
 */
export function thinToFloor(state: SimulationState, config: TunableConfig): SimulationState {
  let next = state;
  while (isOvergrown(next)) {
    const youngest = next.plants.reduce((a, b) => (b.age <= a.age ? b : a));
    next = applyAction(next, { type: 'removePlant', plantId: youngest.id }, config).state;
  }
  return next;
}

export function dueActions(schedule: Schedule, state: SimulationState): Action[] {
  if (state.tick % 24 !== KEEPER_HOUR) return [];
  const day = dayOf(state.tick);
  return schedule
    .filter((entry) => ('on' in entry ? entry.on === day : day % entry.every === 0))
    .map(({ action }) => toAction(action, state))
    .filter((action) => action !== null);
}

type ScheduleFlag =
  | ({ every: number } & (
      | { chore: Chore }
      | { type: Chore['type']; units: Record<string, (amount: number) => Chore> }
    ))
  | { type: Chore['type']; read: (value: string, flag: string) => ScheduleEntry };

function readFilterClean(value: string, flag: string): ScheduleEntry {
  const [when = '', water, ...extra] = value.split(':');
  if (!isRinseWater(water) || extra.length > 0) {
    throw new Error(`--${flag} takes <period or day>:<tank|tap>, e.g. --${flag}=4w:tank or --${flag}=30:tap.`);
  }
  const action: Chore = { type: 'filterClean', water };
  return /^\d+$/.test(when) ? { on: dayNumber(when, flag), action } : { every: period(when, flag), action };
}

function readAmmonia(value: string, flag: string): ScheduleEntry {
  const [on = '', dose, ...extra] = value.split(':');
  const ppm = Number(/^(\d+(?:\.\d+)?)ppm$/.exec(dose ?? '')?.[1]);
  if (!(ppm > 0) || extra.length > 0) throw new Error(`--${flag} takes <day>:<n>ppm, e.g. --${flag}=1:2ppm.`);
  return { on: dayNumber(on, flag), action: { type: 'doseAmmonia', ppm } };
}

function readMediaSwap(value: string, flag: string): ScheduleEntry {
  const [on = '', share = '100%', ...extra] = value.split(':');
  const percent = Number(/^(\d+(?:\.\d+)?)%$/.exec(share)?.[1]);
  if (!(percent > 0 && percent <= 100) || extra.length > 0) {
    throw new Error(`--${flag} takes <day>[:<share>], e.g. --${flag}=30:50%.`);
  }
  return { on: dayNumber(on, flag), action: { type: 'mediaSwap', share: percent / 100 } };
}

const SCHEDULE_FLAGS: Record<string, ScheduleFlag> = {
  feed: {
    every: DAILY,
    type: 'feed',
    units: {
      g: (amount) => ({ type: 'feed', amount }),
      '%': (percent) => ({ type: 'feed', shareOfStock: percent / 100 }),
    },
  },
  'water-change': {
    every: WEEKLY,
    type: 'waterChange',
    units: {
      '%': (percent) => {
        if (percent > 100) throw new Error(`--water-change can't swap more than 100%, got ${percent}%.`);
        return { type: 'waterChange', amount: percent / 100 };
      },
    },
  },
  dose: {
    every: WEEKLY,
    type: 'dose',
    units: {
      ml: (amountMl) => {
        if (amountMl > MAX_DOSE_ML) throw new Error(`--dose takes at most ${MAX_DOSE_ML}ml at once, got ${amountMl}ml.`);
        return { type: 'dose', amountMl };
      },
    },
  },
  'root-tab': {
    every: MONTHLY,
    type: 'rootTab',
    units: {
      tab: (count) => {
        if (!Number.isInteger(count) || count > MAX_ROOT_TABS) {
          throw new Error(`--root-tab pushes whole tabs, 1 to ${MAX_ROOT_TABS} at once, got ${count}.`);
        }
        return { type: 'rootTab', count };
      },
    },
  },
  ammonia: { type: 'doseAmmonia', read: readAmmonia },
  'filter-clean': { type: 'filterClean', read: readFilterClean },
  'media-swap': { type: 'mediaSwap', read: readMediaSwap },
  trim: { every: WEEKLY, chore: { type: 'trimPlants', targetSize: TRIM_TARGET } },
  scrub: { every: WEEKLY, chore: { type: 'scrubAlgae' } },
  'top-off': { every: DAILY, chore: { type: 'topOff' } },
};

export const SCHEDULE_FLAG_NAMES = Object.keys(SCHEDULE_FLAGS);

/** The flag that schedules a chore of this type. */
export const flagOf = (type: Chore['type']): string =>
  SCHEDULE_FLAG_NAMES.find((flag) => {
    const spec = SCHEDULE_FLAGS[flag]!;
    return ('chore' in spec ? spec.chore.type : spec.type) === type;
  }) ?? type;

export interface ScheduleOverride {
  type: Chore['type'];
  entry: ScheduleEntry | null;
}

function period(raw: string, flag: string): number {
  const match = /^(\d+)([dw])$/.exec(raw);
  const days = match === null ? 0 : Number(match[1]) * (match[2] === 'w' ? 7 : 1);
  if (days < 1) throw new Error(`--${flag} period must be <n>d or <n>w, at least a day; got "${raw}".`);
  return days;
}

function dayNumber(raw: string, flag: string): number {
  const day = Number(raw);
  if (!/^\d+$/.test(raw) || day < 1) throw new Error(`--${flag} takes a whole day, 1 or later, got "${raw}".`);
  return day;
}

function amount(units: Record<string, (amount: number) => Chore>, raw: string, flag: string): Chore {
  const match = /^(\d+(?:\.\d+)?)([a-z%]+)$/.exec(raw);
  const make = match !== null && Object.hasOwn(units, match[2]!) ? units[match[2]!] : undefined;
  const value = Number(match?.[1]);
  if (make === undefined || !(value > 0)) {
    throw new Error(`--${flag} takes a positive amount in ${Object.keys(units).join(' or ')}, got "${raw}".`);
  }
  return make(value);
}

export function parseScheduleFlag(flag: string, value: string | undefined): ScheduleOverride | null {
  if (!Object.hasOwn(SCHEDULE_FLAGS, flag)) return null;
  const spec = SCHEDULE_FLAGS[flag]!;
  const type = 'chore' in spec ? spec.chore.type : spec.type;
  if (value === 'off') return { type, entry: null };
  if ('read' in spec) return { type, entry: spec.read(value ?? '', flag) };
  if ('chore' in spec) {
    return { type, entry: { every: value === undefined ? spec.every : period(value, flag), action: spec.chore } };
  }
  const [raw = '', every, ...extra] = (value ?? '').split('/');
  if (extra.length > 0) throw new Error(`--${flag} takes <amount>[/<period>], got "${value}".`);
  return {
    type,
    entry: { every: every === undefined ? spec.every : period(every, flag), action: amount(spec.units, raw, flag) },
  };
}

export function withOverride(schedule: Schedule, { type, entry }: ScheduleOverride): Schedule {
  const at = schedule.findIndex((e) => e.action.type === type);
  const rest = schedule.filter((e) => e.action.type !== type);
  if (entry === null) return rest;
  return at === -1 ? [...rest, entry] : [...rest.slice(0, at), entry, ...rest.slice(at)];
}
