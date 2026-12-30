import type { SimulationState } from '../../simulation/index.js';
import type { ToxinVector, TunableConfig } from '../../simulation/config/index.js';
import { alertLines } from '../../simulation/livestock/tolerance.js';
import { SAMPLE_HOUR, historyOf, joinHistory, runForward, type Mark } from '../../keeper/index.js';
import { toFahrenheit } from '../units.js';
import { TABLE, gradeReading, type Grade, type TableId, type TableReading } from './readings.js';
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
  o2: number;
  co2: number;
  ph: number;
}

export interface ScenarioResult {
  setup: Setup;
  /** The tank as the run found it. */
  opened: SimulationState;
  days: number[];
  cells: Record<TableId, Cell[]>;
  /** Every species the tank held on a sample day, by how many on each. */
  alive: Map<string, number[]>;
  trace: TraceRow[];
  /** Every chore refused, in the tank's making and in the run. */
  refusals: Mark[];
}

interface RunOptions {
  days: number;
  config: TunableConfig;
  traceDay?: number;
}

export function sampleDays(days: number, events: readonly number[] = []): number[] {
  const watched = events.flatMap((event) => EVENT_DAYS.map((d) => event + d));
  const marks = new Set([...STANDARD_DAYS, ...watched].filter((d) => d <= days)).add(days);
  return [...marks].sort((a, b) => a - b);
}

const round = (value: number, digits: number): number => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

const HOURS = 24;

export function runScenario(setup: Setup, { days, config, traceDay }: RunOptions): ScenarioResult {
  const { state: opened, refusals: unmade } = openTank(setup, config);
  const tickOf = (day: number, hour: number): number => opened.tick + (day - 1) * HOURS + hour;
  const marks = sampleDays(days, setup.keeper.schedule.filter(isWatched).map(({ on }) => on));
  const readTicks = marks.map((day) => tickOf(day, SAMPLE_HOUR));
  const traceTicks = traceDay === undefined ? [] : Array.from({ length: HOURS }, (_, hour) => tickOf(traceDay, hour));

  const lines = new Map<number, ToxinVector>();
  const run = runForward(opened, {
    keeper: keeperOf(setup, opened),
    config,
    untilTick: Math.max(...readTicks, ...traceTicks),
    sampleAt: traceTicks,
    observe: (state) => {
      if (readTicks.includes(state.tick)) lines.set(state.tick, alertLines(state));
    },
  });
  const history = joinHistory(historyOf(opened, config), run.history);
  const { ticks, readings, refusals } = history;
  const columns = readTicks.map((tick) => ticks.indexOf(tick));

  const cellsOf = (reading: TableReading<TableId>): Cell[] => {
    const { id, digits, shown = (value: number): number => value } = reading;
    const start = readings[id][0]!;
    return marks.map((day, i) => {
      const recorded = readings[id][columns[i]!] ?? (reading.extinct && start !== null ? 0 : null);
      const value = recorded === null ? null : round(shown(recorded), digits);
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
    days: marks,
    cells: Object.fromEntries(TABLE.map((reading) => [reading.id, cellsOf(reading)])) as Record<TableId, Cell[]>,
    alive: new Map(alive),
    trace: traceTicks.map((tick) => {
      const at = ticks.indexOf(tick);
      const read = (id: 'light' | 'temp' | 'o2' | 'co2' | 'ph'): number => readings[id][at]!;
      return { hour: tick % HOURS, par: read('light'), tempF: toFahrenheit(read('temp')), o2: read('o2'), co2: read('co2'), ph: read('ph') };
    }),
    refusals: [...unmade, ...refusals],
  };
}
