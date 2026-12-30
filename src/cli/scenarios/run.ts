import { applyAction, tick, type Action, type SimulationState } from '../../simulation/index.js';
import { createSimulation } from '../../simulation/state.js';
import { getPh } from '../../simulation/core/carbonate.js';
import type { TunableConfig } from '../../simulation/config/index.js';
import { toFahrenheit } from '../units.js';
import {
  SAMPLE_HOUR,
  VACUUM_SHARE,
  dayOf,
  dueActions,
  failHeater,
  isKeeperHourOf,
  rescapeTank,
  rescueTank,
  runBlackout,
  runOutage,
  thinToFloor,
} from './keeper.js';
import { headCount } from '../../simulation/livestock/colonies/body.js';
import { alertLines } from '../../simulation/livestock/tolerance.js';
import { READINGS, gradeReading, type Grade, type ReadingId } from './readings.js';
import { toConfig, toSeed, type Setup } from './setups.js';

const STANDARD_DAYS = [1, 7, 30, 90, 300];

/** Days past a one-off event that show its dip and its recovery. */
const EVENT_DAYS = [1, 2, 3, 5, 7, 14];

const RNG_SEED = 1234;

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
  days: number[];
  cells: Record<ReadingId, Cell[]>;
  /** Every species the tank held on a sample day, by how many on each. */
  alive: Map<string, number[]>;
  trace: TraceRow[];
}

export type OnRefusal = (type: Action['type'], message: string) => void;

interface RunOptions {
  days: number;
  config: TunableConfig;
  traceDay?: number;
  onRefusal?: OnRefusal;
}

interface KeepOptions {
  config: TunableConfig;
  untilTick: number;
  observe?: (state: SimulationState) => void;
  onRefusal?: OnRefusal;
}

const ROUTINE_NO_OPS: ReadonlySet<Action['type']> = new Set(['scrubAlgae', 'trimPlants', 'topOff']);

export function keepTank(setup: Setup, { config, untilTick, observe, onRefusal }: KeepOptions): SimulationState {
  let state = createSimulation(
    { ...toConfig(setup), optics: config.optics, plants: config.plants },
    toSeed(setup),
    RNG_SEED
  );
  observe?.(state);
  while (state.tick < untilTick) {
    if (setup.rescapeOn !== undefined && isKeeperHourOf(setup.rescapeOn, state.tick)) {
      state = rescapeTank(state, config);
    }
    if (setup.heaterFailsOn !== undefined && isKeeperHourOf(setup.heaterFailsOn, state.tick)) {
      state = failHeater(state);
    }
    if (setup.filterOff !== undefined && setup.filter !== null) state = runOutage(state, setup.filterOff);
    if (setup.blackout !== undefined && setup.light !== null) state = runBlackout(state, setup.blackout);
    if (setup.rescue !== undefined && isKeeperHourOf(setup.rescue.day, state.tick)) {
      const result = rescueTank(state, setup.rescue, config);
      if (result.state === state) onRefusal?.('waterChange', result.message);
      state = result.state;
    }
    for (const due of dueActions(setup.schedule, state)) {
      const action = due.type === 'waterChange' ? { ...due, vacuum: setup.vacuum ?? VACUUM_SHARE } : due;
      const result = applyAction(state, action, config);
      if (result.state === state && !ROUTINE_NO_OPS.has(action.type)) onRefusal?.(action.type, result.message);
      state = action.type === 'trimPlants' ? thinToFloor(result.state, config) : result.state;
    }
    state = tick(state, config);
    observe?.(state);
  }
  return state;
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

const tickOfDay = (day: number): number => (day - 1) * 24 + SAMPLE_HOUR;

type Readout = Record<ReadingId, number | null>;

export function runScenario(setup: Setup, { days, config, traceDay, onRefusal }: RunOptions): ScenarioResult {
  const oneOffs = setup.schedule.flatMap((entry) => ('on' in entry ? [entry.on] : []));
  const outages = [setup.filterOff, setup.blackout].flatMap((outage) => (outage === undefined ? [] : [outage.day]));
  const marks = sampleDays(days, [...outages, ...oneOffs]);
  let start: Readout | undefined;
  const cells = Object.fromEntries(READINGS.map((r) => [r.id, [] as Cell[]])) as Record<ReadingId, Cell[]>;
  const trace: TraceRow[] = [];
  const alive = new Map<string, number[]>();

  const observe = (state: SimulationState): void => {
    start ??= Object.fromEntries(READINGS.map((r) => [r.id, r.read(state, config)])) as Readout;
    if (dayOf(state.tick) === traceDay) {
      trace.push({
        hour: state.tick % 24,
        par: state.resources.light,
        tempF: toFahrenheit(state.resources.temperature),
        o2: state.resources.oxygen,
        co2: state.resources.co2,
        ph: getPh(state.resources),
      });
    }

    const day = marks.find((d) => tickOfDay(d) === state.tick);
    if (day === undefined) return;
    const heads = [
      ...[...state.fish, ...state.plants].map(({ species }) => ({ species, count: 1 })),
      ...state.colonies.map((colony) => ({ species: colony.species, count: Math.round(headCount(colony)) })),
    ];
    for (const { species, count } of heads) {
      if (!alive.has(species)) alive.set(species, marks.map(() => 0));
      alive.get(species)![marks.indexOf(day)]! += count;
    }
    const lines = alertLines(state);
    for (const reading of READINGS) {
      const raw = reading.read(state, config) ?? (reading.extinct && start[reading.id] !== null ? 0 : null);
      const value = raw === null ? null : round(raw, reading.digits);
      const grade = gradeReading(reading, value, {
        day,
        cycled: setup.cycled,
        start: start[reading.id],
        lines,
        overrides: setup.bands,
      });
      cells[reading.id].push({ value, grade });
    }
  };

  const untilTick = Math.max(tickOfDay(marks[marks.length - 1]!), (traceDay ?? 0) * 24 - 1);
  keepTank(setup, { config, untilTick, observe, onRefusal });
  return { setup, days: marks, cells, alive, trace };
}
