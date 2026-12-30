import type { SimulationState } from '../../simulation/index.js';
import type { ToxinVector, TunableConfig } from '../../simulation/config/index.js';
import { alertLines } from '../../simulation/livestock/tolerance.js';
import { SAMPLE_HOUR, dayOf, historyOf, joinHistory, runForward, type History, type Mark, type RunLength, type RunOptions } from '../../keeper/index.js';
import { toFahrenheit } from '../units.js';
import { TABLE, gradeReading, type Grade, type TableId, type TableReading } from './readings.js';
import { isWatched } from './schedule-flags.js';
import { keeperOf, openTank, type Setup } from './setups.js';

const HOURS = 24;

const STANDARD_DAYS = [1, 7, 30, 90, 300];

/** Days past a one-off event that show its dip and its recovery. */
const EVENT_DAYS = [1, 2, 3, 5, 7, 14];

export interface Cell {
  value: number | null;
  grade: Grade | null;
}

export interface TraceRow {
  hour: number;
  par: number;
  tempF: number;
  /** Null in a dry tank, as the two after it. */
  o2: number | null;
  co2: number | null;
  ph: number | null;
}

export interface Kept {
  /** The tank as the run found it. */
  opened: SimulationState;
  /** The tank as it left it. */
  ended: SimulationState;
  /** The run's, the tank as it was opened its first sample. */
  history: History;
  /** Every chore refused, in the tank's making and in the run. */
  refusals: Mark[];
}

export interface ScenarioResult extends Omit<Kept, 'history'> {
  setup: Setup;
  days: number[];
  cells: Record<TableId, Cell[]>;
  /** Every species the tank held on a sample day, by how many on each. */
  alive: Map<string, number[]>;
  trace: TraceRow[];
}

/** A run of so many days read on the standard ones, or one read on the days named. */
type ScenarioOptions = { config: TunableConfig; traceDay?: number } & (
  | { days: number; checkIns?: never }
  | { checkIns: readonly number[]; days?: never }
);

export function sampleDays(days: number, events: readonly number[] = []): number[] {
  const watched = events.flatMap((event) => EVENT_DAYS.map((d) => event + d));
  const marks = new Set([...STANDARD_DAYS, ...watched].filter((d) => d <= days)).add(days);
  return [...marks].sort((a, b) => a - b);
}

const round = (value: number, digits: number): number => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

/** Opens a setup's tank and carries it forward under its keeper, for as long and as closely read as `options` say of the tank it opens. */
export function keepTank(
  setup: Setup,
  config: TunableConfig,
  options: (opened: SimulationState) => RunLength & Pick<RunOptions, 'observe' | 'sampleEvery' | 'sampleAt'>
): Kept {
  const { state: opened, refusals } = openTank(setup, config);
  const { state: ended, history } = runForward(opened, { ...options(opened), keeper: keeperOf(setup, opened), config });
  return { opened, ended, history: joinHistory(historyOf(opened, config), history), refusals: [...refusals, ...history.refusals] };
}

/** A line a chore the tank refused, by the first day it did, on the run's days or the life's where it was still being grown. */
export function refusalsOf(label: string, { opened, refusals }: Pick<Kept, 'opened' | 'refusals'>): string[] {
  const first = refusals.filter(({ type }, i) => refusals.findIndex((other) => other.type === type) === i);
  return first.map(({ tick, type, message }) => {
    const when = tick < opened.tick ? `day ${dayOf(tick)} of its life` : `day ${dayOf(tick - opened.tick)}`;
    return `${label}, ${when}: ${type} refused: ${message}`;
  });
}

/** The tick a run's day is read at, or any other hour of it. */
export const tickOf = ({ tick }: Pick<SimulationState, 'tick'>, day: number, hour = SAMPLE_HOUR): number => tick + (day - 1) * HOURS + hour;

export function runScenario(setup: Setup, options: ScenarioOptions): ScenarioResult {
  const { config, traceDay } = options;
  const marks = options.days === undefined ? [...options.checkIns] : sampleDays(options.days, setup.keeper.schedule.filter(isWatched).map(({ on }) => on));
  const traceTicksOf = (opened: SimulationState): number[] =>
    traceDay === undefined ? [] : Array.from({ length: HOURS }, (_, hour) => tickOf(opened, traceDay, hour));

  const lines = new Map<number, ToxinVector>();
  const { opened, ended, history, refusals } = keepTank(setup, config, (tank) => {
    const readTicks = marks.map((day) => tickOf(tank, day));
    const traceTicks = traceTicksOf(tank);
    return {
      untilTick: Math.max(...readTicks, ...traceTicks),
      sampleAt: traceTicks,
      observe: (state): void => {
        if (readTicks.includes(state.tick)) lines.set(state.tick, alertLines(state));
      },
    };
  });
  const { ticks, readings } = history;
  const readTicks = marks.map((day) => tickOf(opened, day));
  const columns = readTicks.map((tick) => ticks.indexOf(tick));

  const cellsOf = (reading: TableReading<TableId>): Cell[] => {
    const { id, digits } = reading;
    const shown = (value: number): number => reading.shown?.(value, opened.tank.capacity) ?? value;
    const start = readings[reading.diedOf ?? id][0]!;
    const before = reading.diedOf === undefined ? 0 : readings[id][0]!;
    return marks.map((day, i) => {
      const recorded = readings[id][columns[i]!] ?? (reading.extinct && start !== null ? 0 : null);
      const value = recorded === null ? null : round(shown(recorded - before), digits);
      const grade = gradeReading(reading, value, {
        day,
        cycled: !setup.uncycled,
        start: start === null ? null : shown(start),
        lines: lines.get(readTicks[i]!)!,
        overrides: setup.bands,
      });
      return { value, grade };
    });
  };

  const alive = Object.entries(history.alive)
    .map(([species, counts]) => [species, columns.map((column) => counts[column]!)] as const)
    .filter(([, counts]) => counts.some((count) => count > 0));

  return {
    setup,
    opened,
    ended,
    days: marks,
    cells: Object.fromEntries(TABLE.map((reading) => [reading.id, cellsOf(reading)])) as Record<TableId, Cell[]>,
    alive: new Map(alive),
    trace: traceTicksOf(opened).map((tick) => {
      const at = ticks.indexOf(tick);
      return {
        hour: tick % HOURS,
        par: readings.light[at]!,
        tempF: toFahrenheit(readings.temp[at]!),
        o2: readings.o2[at]!,
        co2: readings.co2[at]!,
        ph: readings.ph[at]!,
      };
    }),
    refusals,
  };
}
