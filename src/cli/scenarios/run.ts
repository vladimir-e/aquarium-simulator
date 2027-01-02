import { HOURS_PER_DAY, faultText, toFahrenheit, type SimulationState } from '../../simulation/index.js';
import { SAMPLE_HOUR, dayOf, historyOf, joinHistory, runForward, type DatedFault, type History, type Mark, type RunLength, type RunOptions } from '../../keeper/index.js';
import { round } from '../units.js';
import { TABLE, gradeReading, tableBands, type Grade, type TableBands, type TableId, type TableReading } from './readings.js';
import { isWatched } from './schedule-flags.js';
import { keeperOf, openTank, type Setup } from './setups.js';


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
  /** What either asked of a stock past its bound. */
  faults: DatedFault[];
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
type ScenarioOptions = { traceDay?: number } & (
  | { days: number; checkIns?: never }
  | { checkIns: readonly number[]; days?: never }
);

export function sampleDays(days: number, events: readonly number[] = []): number[] {
  const watched = events.flatMap((event) => EVENT_DAYS.map((d) => event + d));
  const marks = new Set([...STANDARD_DAYS, ...watched].filter((d) => d <= days)).add(days);
  return [...marks].sort((a, b) => a - b);
}

/** Opens a setup's tank and carries it forward under its keeper, for as long and as closely read as `options` say of the tank it opens. */
export function keepTank(
  setup: Setup,
  options: (opened: SimulationState) => RunLength & Pick<RunOptions, 'observe' | 'sampleEvery' | 'sampleAt'>
): Kept {
  const { state: opened, refusals, faults } = openTank(setup);
  const run = runForward(opened, { ...options(opened), keeper: keeperOf(setup, opened) });
  return {
    opened,
    ended: run.state,
    history: joinHistory(historyOf(opened), run.history),
    refusals: [...refusals, ...run.history.refusals],
    faults: [...faults, ...run.faults],
  };
}

/** The first of each kind, and how many there were. */
function firstOfEach<T>(all: readonly T[], kind: (each: T) => string): { first: T; times: number }[] {
  const kinds = new Map<string, { first: T; times: number }>();
  for (const each of all) {
    const same = kinds.get(kind(each));
    if (same) same.times++;
    else kinds.set(kind(each), { first: each, times: 1 });
  }
  return [...kinds.values()];
}

/** The day a tick fell on, on the run's days or the life's where the tank was still being grown. */
const dayIn = (opened: SimulationState, tick: number): string => (tick < opened.tick ? `day ${dayOf(tick)} of its life` : `day ${dayOf(tick - opened.tick)}`);

/** A line a stock and what took it past its bound, by when it first did. */
export const faultLines = (faults: readonly DatedFault[], when: (tick: number) => string): string[] =>
  firstOfEach(faults, ({ resource, cause, part }) => `${resource}/${cause}/${part}`).map(
    ({ first, times }) => `${when(first.tick - 1)}: ${faultText(first)}${times > 1 ? `, the first of ${times} times` : ''}`
  );

export const faultsTold = (label: string, { opened, faults }: Pick<Kept, 'opened' | 'faults'>): string[] =>
  faultLines(faults, (tick) => `${label}, ${dayIn(opened, tick)}`);

/** A line a chore the tank refused, by the first day it did. */
export function refusalsOf(label: string, { opened, refusals }: Pick<Kept, 'opened' | 'refusals'>): string[] {
  return firstOfEach(refusals, ({ type }) => type).map(({ first: { tick, type, message } }) => `${label}, ${dayIn(opened, tick)}: ${type} refused: ${message}`);
}

/** The tick a run's day is read at, or any other hour of it. */
export const tickOf = ({ tick }: Pick<SimulationState, 'tick'>, day: number, hour = SAMPLE_HOUR): number => tick + (day - 1) * HOURS_PER_DAY + hour;

export function runScenario(setup: Setup, options: ScenarioOptions): ScenarioResult {
  const { traceDay } = options;
  const marks = options.days === undefined ? [...options.checkIns] : sampleDays(options.days, setup.keeper.schedule.filter(isWatched).map(({ on }) => on));
  const traceTicksOf = (opened: SimulationState): number[] =>
    traceDay === undefined ? [] : Array.from({ length: HOURS_PER_DAY }, (_, hour) => tickOf(opened, traceDay, hour));

  const bands = new Map<number, TableBands>();
  const { opened, ended, history, refusals, faults } = keepTank(setup, (tank) => {
    const readTicks = marks.map((day) => tickOf(tank, day));
    const traceTicks = traceTicksOf(tank);
    return {
      untilTick: Math.max(...readTicks, ...traceTicks),
      sampleAt: traceTicks,
      observe: ({ after }): void => {
        if (readTicks.includes(after.tick)) bands.set(after.tick, tableBands(after));
      },
    };
  });
  const { ticks, readings } = history;
  const readTicks = marks.map((day) => tickOf(opened, day));
  const columns = readTicks.map((tick) => ticks.indexOf(tick));

  const cellsOf = (reading: TableReading<TableId>): Cell[] => {
    const { id, digits } = reading;
    const shown = (value: number): number => reading.shown?.(value, opened.tank.capacity) ?? value;
    const start = readings[reading.countedFrom ?? id][0]!;
    const before = reading.countedFrom === undefined ? 0 : readings[id][0]!;
    return marks.map((day, i) => {
      const recorded = readings[id][columns[i]!] ?? (reading.extinct && start !== null ? 0 : null);
      const value = recorded === null ? null : round(shown(recorded - before), digits);
      const grade = gradeReading(reading, value, {
        day,
        cycled: !setup.uncycled,
        start: start === null ? null : shown(start),
        bands: bands.get(readTicks[i]!)!,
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
        hour: tick % HOURS_PER_DAY,
        par: readings.light[at]!,
        tempF: toFahrenheit(readings.temp[at]!),
        o2: readings.o2[at]!,
        co2: readings.co2[at]!,
        ph: readings.ph[at]!,
      };
    }),
    refusals,
    faults,
  };
}
