import { DEFAULT_CONFIG, STATE_VERSION, type SimulationState } from '../../index.js';
import { historyOf, joinHistory, lastSamples, type Chore, type History, type Keeper, type Run } from '../../keeper/index.js';
import { openPreset, type PresetId } from '../../presets/index.js';
import { reached, titleOf, type Reach } from '../hands/index.js';
import type { Done } from '../hands/record.js';
import { KEPT_SAMPLES } from './sampling.js';

/** A tank someone has open: the tank itself, who looks after it, and what has been recorded of it since it was. */
export interface LabTank {
  state: SimulationState;
  keeper: Keeper;
  /** The keeper's chores the reader does instead. */
  taken: Chore['type'][];
  history: History;
  /** Everything done to it by hand, oldest first. */
  done: Done[];
}

/** Entries of the engine's log a tank is carried with. Nothing here reads them, and all of them cross to the worker and back with every beat. */
export const KEPT_LOGS = 100;

export function freshTank(id: PresetId): LabTank {
  const { state, keeper } = openPreset(id);
  return { state, keeper, taken: [], history: historyOf(state, DEFAULT_CONFIG), done: [] };
}

const recorded = (earlier: History, later: History): History => lastSamples(joinHistory(earlier, later), KEPT_SAMPLES);

export const carried = (tank: LabTank, { state, history }: Run): LabTank => ({
  ...tank,
  state: { ...state, logs: state.logs.slice(-KEPT_LOGS) },
  history: recorded(tank.history, history),
});

/** The routine with each chore due when its own period is up, counted from a tank's first day. */
const fromDayOne = ({ schedule, ...keeper }: Keeper): Keeper => ({
  ...keeper,
  schedule: schedule.map((entry) => ('on' in entry ? entry : { ...entry, from: entry.every })),
});

/** The tank after a hand has been laid on it, with that on its record: the same tank where it did not take it. */
export function handled(tank: LabTank, reach: Reach): LabTank {
  const { state: before, history } = tank;
  const state = reached(before, reach);
  if (state === before) return tank;
  const entry: Done = { tick: state.tick, ...reach, title: titleOf(reach, before) };
  if (reach.hand === 'size') return { ...tank, state, keeper: fromDayOne(tank.keeper), history: historyOf(state, DEFAULT_CONFIG), done: [entry] };
  const now = historyOf(state, DEFAULT_CONFIG, state.logs.slice(before.logs.length));
  return { ...tank, state, history: recorded(history, now), done: [...tank.done, entry] };
}

/** Bump when the shape of a saved tank changes. What the engine keeps in one has its own version beside it. */
export const SAVE_VERSION = 2;

export interface SavedTank {
  save: number;
  engine: number;
  tank: LabTank;
}

export const toSave = (tank: LabTank): SavedTank => ({ save: SAVE_VERSION, engine: STATE_VERSION, tank });

/** The tank a save holds, or nothing where another version of the lab or the engine wrote it. */
export const fromSave = (saved: SavedTank | undefined): LabTank | null =>
  saved?.save === SAVE_VERSION && saved.engine === STATE_VERSION ? saved.tank : null;
