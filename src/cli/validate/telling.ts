/** What the stories are told with: how a check is put, and how a tank is changed for one. */

import type { Action, PoweredDevice } from '../../simulation/index.js';
import type { ScheduleEntry } from '../../keeper/index.js';
import { withEvent } from '../scenarios/schedule-flags.js';
import type { Setup } from '../scenarios/setups.js';
import type { Check, Open } from './check.js';
import { live, type Life, type Moment } from './life.js';

export interface Told {
  checks: Check[];
  faults: string[];
}

export interface Story {
  id: string;
  tells: string;
  tell: () => Told;
}

interface Telling<Tank extends string> extends Omit<Story, 'tell'> {
  days: number;
  /** Hours between readings: 1 when left out, for what is over within a day. */
  sampleEvery?: number;
  /** How many draws of its tanks it is told on, its own first: more than one where what happens turns on who dies or what hatches. */
  seeds?: number;
  /** The tanks it is told by, each kept from its opening. */
  tanks: Record<Tank, Setup>;
  /** What must happen, as relations over what they lived through. */
  check: (lives: Record<Tank, Life>) => Check[];
}

const onSeed = (kept: Setup, past: number): Setup => ({ ...kept, recipe: { ...kept.recipe, rngSeed: kept.recipe.rngSeed + past } });

/** One check as it came out on every seed: it holds, and is excused, only where it is on all of them, and shows the first it is not on. */
export function onEverySeed(told: readonly Check[]): Check {
  const [own] = told as readonly [Check, ...Check[]];
  if (told.length === 1) return own;
  const holds = told.every((check) => check.holds);
  const shown = told.find((check) => !check.holds && check.open?.within !== true) ?? told.find((check) => !check.holds) ?? own;
  const open = own.open && { ...own.open, within: told.every((check) => check.holds || check.open?.within === true) };
  return { ...own, holds, seen: `${shown.seen}; it holds on ${told.filter((check) => check.holds).length} of ${told.length} seeds`, ...(open && { open }) };
}

/** A story told by keeping its tanks and checking what they lived through. */
export function story<Tank extends string>({ days, sampleEvery = 1, seeds = 1, tanks, check, ...rest }: Telling<Tank>): Story {
  return {
    ...rest,
    tell: (): Told => {
      const told = Array.from({ length: seeds }, (_, past): Told => {
        const lived = (Object.entries(tanks) as [Tank, Setup][]).map(([tank, kept]) => [tank, live(onSeed(kept, past), days, sampleEvery)] as const);
        const lives = Object.fromEntries(lived.map(([tank, { life }]) => [tank, life])) as Record<Tank, Life>;
        return { checks: check(lives), faults: lived.flatMap(([, { faults }]) => faults) };
      });
      return { checks: told[0]!.checks.map((_, i) => onEverySeed(told.map(({ checks }) => checks[i]!))), faults: told.flatMap(({ faults }) => faults) };
    },
  };
}

export const says = (what: string, holds: boolean, seen: string, open?: Open): Check => ({ says: what, holds, seen, ...(open && { open }) });
/** A figure to so many places, never a minus before nothing; a dash where there was none to read. */
export const fixed = (value: number, digits: number): string => (Number.isNaN(value) ? '—' : value.toFixed(digits).replace(/^-(0\.?0*)$/, '$1'));
export const first = (day: number): string => (day === Infinity ? 'none died' : `the first on day ${day}`);
export const on = ({ value, day }: Moment, digits: number, unit: string): string => `${fixed(value, digits)} ${unit} on day ${day}`;
export const percent = (share: number): string => `${fixed(100 * share, 0)} %`;

export const withDay = (kept: Setup, entry: ScheduleEntry): Setup => ({
  ...kept,
  keeper: { ...kept.keeper, schedule: withEvent(kept.keeper.schedule, entry) },
});

/** The tank with nobody trimming or thinning its plants. */
export const uncut = (kept: Setup): Setup => ({
  ...kept,
  keeper: { ...kept.keeper, schedule: kept.keeper.schedule.filter(({ action: { type } }) => type !== 'trimPlants' && type !== 'thinPlanting') },
});

/** A device switched off for good, as one that fails. */
export const offForGood = (device: PoweredDevice): Action => ({ type: 'setDevice', device, settings: { enabled: false } });

export const without = (device: PoweredDevice, kept: Setup): Setup => withDay(kept, { on: 1, action: offForGood(device) });

/** Growth of a population over the last 60 days of a run, a month on the month before it. */
export const lastMonth = (life: Life, id: 'fish' | 'cherry_shrimp_mass', days: number): number =>
  life.mean(id, days - 29, days) / life.mean(id, days - 59, days - 30) - 1;

/** Whether a month's growth is that of a population that has stopped growing, its broods coming and going. */
export const levelsOff = (growth: number): boolean => Math.abs(growth) < 0.1;

/** Whether what peaked has fallen to a quarter of it. */
export const hasFallen = ({ value }: Moment, end: number): boolean => end < value / 4;
