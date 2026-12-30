import type { SimulationState } from '../../simulation/index.js';
import { getPh } from '../../simulation/core/carbonate.js';
import type { TunableConfig } from '../../simulation/config/index.js';
import { SAMPLE_HOUR, runForward, type Refusal } from '../../keeper/index.js';
import { toFahrenheit } from '../units.js';
import { headCount } from '../../simulation/livestock/colonies/body.js';
import { alertLines } from '../../simulation/livestock/tolerance.js';
import { READINGS, gradeReading, type Grade, type ReadingId } from './readings.js';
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
  cells: Record<ReadingId, Cell[]>;
  /** Every species the tank held on a sample day, by how many on each. */
  alive: Map<string, number[]>;
  trace: TraceRow[];
  /** Every chore refused, in the tank's making and in the run. */
  refusals: Refusal[];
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

const traceRow = ({ tick, resources }: SimulationState): TraceRow => ({
  hour: tick % 24,
  par: resources.light,
  tempF: toFahrenheit(resources.temperature),
  o2: resources.oxygen,
  co2: resources.co2,
  ph: getPh(resources),
});

const headsOf = ({ fish, plants, colonies }: SimulationState): { species: string; count: number }[] => [
  ...[...fish, ...plants].map(({ species }) => ({ species, count: 1 })),
  ...colonies.map((colony) => ({ species: colony.species, count: Math.round(headCount(colony)) })),
];

export function runScenario(setup: Setup, { days, config, traceDay }: RunOptions): ScenarioResult {
  const { state: opened, refusals: unmade } = openTank(setup, config);
  const tickOf = (day: number, hour: number): number => opened.tick + (day - 1) * 24 + hour;
  const marks = sampleDays(days, setup.keeper.schedule.filter(isWatched).map(({ on }) => on));
  const traceHours = traceDay === undefined ? [] : Array.from({ length: 24 }, (_, hour) => tickOf(traceDay, hour));

  const start = Object.fromEntries(READINGS.map((r) => [r.id, r.read(opened, config)])) as Record<ReadingId, number | null>;
  const { history, refusals } = runForward(opened, {
    keeper: keeperOf(setup, opened),
    config,
    untilTick: Math.max(tickOf(marks[marks.length - 1]!, SAMPLE_HOUR), ...traceHours),
    sampleAt: traceHours,
  });

  const cells = Object.fromEntries(READINGS.map((r) => [r.id, [] as Cell[]])) as Record<ReadingId, Cell[]>;
  const alive = new Map<string, number[]>();
  const byTick = new Map(history.map((state) => [state.tick, state]));
  marks.forEach((day, column) => {
    const state = byTick.get(tickOf(day, SAMPLE_HOUR))!;
    for (const { species, count } of headsOf(state)) {
      if (!alive.has(species)) alive.set(species, marks.map(() => 0));
      alive.get(species)![column]! += count;
    }
    const lines = alertLines(state);
    for (const reading of READINGS) {
      const raw = reading.read(state, config) ?? (reading.extinct && start[reading.id] !== null ? 0 : null);
      const value = raw === null ? null : round(raw, reading.digits);
      const grade = gradeReading(reading, value, {
        day,
        cycled: !setup.uncycled,
        start: start[reading.id],
        lines,
        overrides: setup.bands,
      });
      cells[reading.id].push({ value, grade });
    }
  });

  const trace = [opened, ...history].filter(({ tick }) => traceHours.includes(tick)).map(traceRow);
  return { setup, opened, days: marks, cells, alive, trace, refusals: [...unmade, ...refusals] };
}
