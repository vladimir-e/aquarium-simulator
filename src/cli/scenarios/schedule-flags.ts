import { isRinseWater, MAX_DOSE_ML, MAX_ROOT_TABS } from '../../simulation/index.js';
import type { Chore, Schedule, ScheduleEntry } from '../../keeper/index.js';
import { DAILY, MONTHLY, TRIM_TARGET, WEEKLY } from './setups.js';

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

/** The schedule with every chore of a type replaced where the first of them stood, or dropped. A trim takes the thinning after it along. */
export function withOverride(schedule: Schedule, { type, entry }: ScheduleOverride): Schedule {
  const replaced: Chore['type'][] = type === 'trimPlants' ? [type, 'thinPlanting'] : [type];
  const at = schedule.findIndex((e) => replaced.includes(e.action.type));
  const rest = schedule.filter((e) => !replaced.includes(e.action.type));
  if (entry === null) return rest;
  const added: Schedule = type === 'trimPlants' ? [entry, { ...entry, action: { type: 'thinPlanting' } }] : [entry];
  return at === -1 ? [...rest, ...added] : [...rest.slice(0, at), ...added, ...rest.slice(at)];
}
