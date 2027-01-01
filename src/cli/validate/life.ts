import type { ColonySpecies, FishSpecies, PlantSpecies, SimulationState } from '../../simulation/index.js';
import type { ToxinVector, TunableConfig } from '../../simulation/config/index.js';
import { alertLines, fishHardiness, oxygenEdge } from '../../simulation/livestock/tolerance.js';
import { dayOf, type History } from '../../keeper/index.js';
import type { ReadingId } from '../../readings/index.js';
import { nonFinitePaths } from '../../simulation/tests/leaves.js';
import { keepTank, refusalsOf, tickOf, type Kept } from '../scenarios/run.js';
import type { Setup } from '../scenarios/setups.js';

/** A figure and the day of the run it was read on. */
export interface Moment {
  value: number;
  day: number;
}

/** Of a tank as it was opened: the ppm its toxins alert at, and the mg/L of oxygen the first of its fish is harmed under. */
export type Lines = ToxinVector & { oxygen: number };

const linesOf = (opened: SimulationState): Lines => ({
  ...alertLines(opened),
  oxygen: Math.max(0, ...opened.fish.map((fish) => oxygenEdge(fishHardiness(fish)))),
});

/**
 * What a story's tank lived through, read by the days of the run. A figure the
 * tank had nothing to read off is NaN, and any span with one in it, so no
 * comparison with it holds.
 */
export interface Life {
  lines: Lines;
  tallies: History['tallies'];
  /** The day the first fish was lost, Infinity where none was. */
  firstLoss: number;
  /** The hour of the run it was last read with no fish lost yet, its last where none was. */
  intactUntil: number;
  /** How many of a species live at 14:00 of a day, 0 of one the tank never held. */
  alive: (species: FishSpecies | PlantSpecies | ColonySpecies, day: number) => number;
  /** Mean health of a species' fish at 14:00 of a day, %; NaN where none lived. */
  health: (species: FishSpecies, day: number) => number;
  /** At 14:00 of a day. */
  at: (id: ReadingId, day: number) => number;
  /** At an hour of the run, counted from its opening. */
  atHour: (id: ReadingId, hour: number) => Moment;
  /** The highest and the lowest it stood from one day through another, the whole run when left out. */
  peak: (id: ReadingId, from?: number, to?: number) => Moment;
  low: (id: ReadingId, from?: number, to?: number) => Moment;
  /** Its mean over those days. */
  mean: (id: ReadingId, from: number, to: number) => number;
}

export interface Lived {
  life: Life;
  faults: string[];
}

/** What no run may leave, whatever its tank came to: a chore its keeper asked for and the tank would not take, or a figure off the number line. */
export function faultsIn(name: string, kept: Pick<Kept, 'opened' | 'ended' | 'refusals'>): string[] {
  const broken = nonFinitePaths(kept.ended);
  return [...refusalsOf(name, kept), ...(broken.length === 0 ? [] : [`${name}: no finite number at ${broken.slice(0, 3).join(', ')}`])];
}

/** The fish of a tank at 14:00 of each day, by the tick. */
type Shoals = ReadonlyMap<number, SimulationState['fish']>;

/** A run's history from where it `opened`, its toxins alerting at `lines` and its fish as `shoals` has them, as a story reads it. */
export function lifeOf(opened: Pick<SimulationState, 'tick'>, lines: Lines, history: History, shoals: Shoals = new Map()): Life {
  const { ticks, readings, alive, tallies } = history;
  const dayAt = (tick: number): number => dayOf(tick - opened.tick);

  const moments = (id: ReadingId, from = 1, to = Infinity): Moment[] =>
    readings[id].map((value, i) => ({ value: value ?? NaN, day: dayAt(ticks[i]!) })).filter(({ day }) => day >= from && day <= to);
  const extreme = (beats: (a: number, b: number) => boolean) => (id: ReadingId, from?: number, to?: number): Moment => {
    const [first = { value: NaN, day: NaN }, ...rest] = moments(id, from, to);
    return rest.reduce((best, moment) => (Number.isNaN(moment.value) || beats(moment.value, best.value) ? moment : best), first);
  };
  const at = (column: readonly (number | null)[] | undefined, day: number): number => column?.[ticks.indexOf(tickOf(opened, day))] ?? NaN;
  const lost = ticks.findIndex((_, i) => i > 0 && readings.fish[i]! < readings.fish[i - 1]!);

  return {
    lines,
    tallies,
    firstLoss: lost < 0 ? Infinity : dayAt(ticks[lost]!),
    intactUntil: ticks.at(lost < 0 ? -1 : lost - 1)! - opened.tick,
    alive: (species, day) => (alive[species] === undefined ? 0 : at(alive[species], day)),
    health: (species, day): number => {
      const fish = (shoals.get(tickOf(opened, day)) ?? []).filter((each) => each.species === species);
      return fish.reduce((sum, { health }) => sum + health, 0) / fish.length;
    },
    at: (id, day) => at(readings[id], day),
    atHour: (id, hour) => ({ value: readings[id][ticks.indexOf(opened.tick + hour)] ?? NaN, day: dayOf(hour) }),
    peak: extreme((a, b) => a > b),
    low: extreme((a, b) => a < b),
    mean: (id, from, to): number => {
      const read = moments(id, from, to);
      return read.reduce((sum, { value }) => sum + value, 0) / read.length;
    },
  };
}

/** Keeps a tank for so many days, read every `sampleEvery` hours. */
export function live(setup: Setup, days: number, sampleEvery: number, config: TunableConfig): Lived {
  const shoals = new Map<number, SimulationState['fish']>();
  const kept = keepTank(setup, config, (opened) => ({
    days,
    sampleEvery,
    observe: ({ tick, fish }): void => {
      if (tick === tickOf(opened, dayOf(tick - opened.tick))) shoals.set(tick, fish);
    },
  }));
  return { life: lifeOf(kept.opened, linesOf(kept.opened), kept.history, shoals), faults: faultsIn(setup.name, kept) };
}
