import type { ToxinVector, TunableConfig } from '../../simulation/config/index.js';
import { alertLines } from '../../simulation/livestock/tolerance.js';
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

/** What a story's tank lived through, read by the days of the run. */
export interface Life {
  /** ppm the toxins alert at in the tank as it was opened. */
  lines: ToxinVector;
  tallies: History['tallies'];
  /** At 14:00 of a day; 0 where the tank had nothing left to read it off. */
  at: (id: ReadingId, day: number) => number;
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

/** Keeps a tank for so many days, read every `sampleEvery` hours. */
export function live(setup: Setup, days: number, sampleEvery: number, config: TunableConfig): Lived {
  const kept = keepTank(setup, config, () => ({ days, sampleEvery }));
  const { opened, history } = kept;
  const { ticks, readings, tallies } = history;
  const dayAt = (tick: number): number => dayOf(tick - opened.tick);

  const moments = (id: ReadingId, from = 1, to = Infinity): Moment[] =>
    readings[id].flatMap((value, i) => {
      const day = dayAt(ticks[i]!);
      return value === null || day < from || day > to ? [] : [{ value, day }];
    });
  const extreme = (beats: (a: number, b: number) => boolean) => (id: ReadingId, from?: number, to?: number): Moment =>
    moments(id, from, to).reduce((best, moment) => (beats(moment.value, best.value) ? moment : best));

  return {
    life: {
      lines: alertLines(opened),
      tallies,
      at: (id, day) => readings[id][ticks.indexOf(tickOf(opened, day))] ?? 0,
      peak: extreme((a, b) => a > b),
      low: extreme((a, b) => a < b),
      mean: (id, from, to): number => {
        const read = moments(id, from, to);
        return read.length === 0 ? 0 : read.reduce((sum, { value }) => sum + value, 0) / read.length;
      },
    },
    faults: faultsIn(setup.name, kept),
  };
}
