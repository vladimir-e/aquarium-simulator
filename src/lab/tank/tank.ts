import grown from 'virtual:grown';
import { DEFAULT_CONFIG, STATE_VERSION } from '../../index.js';
import { historyOf, joinHistory, lastSamples, type History, type Keeper } from '../../keeper/index.js';
import { PRESETS, type PresetId } from '../../presets/index.js';
import type { GrownTank } from '../grow/grow.js';
import type { Lived } from '../hands/keeping.js';
import { HANDS, reached, titleOf } from '../hands/index.js';
import type { Done, LabTank, Reach } from '../terms.js';
import { KEPT_SAMPLES } from './sampling.js';

/** Entries of the engine's log a tank is carried with. Nothing here reads them, and all of them cross to the worker and back with every beat. */
export const KEPT_LOGS = 100;

const GROWN = grown as Record<PresetId, GrownTank>;

const FRESH = Object.fromEntries(
  PRESETS.map(({ id, keeper }): [PresetId, LabTank] => [id, { ...GROWN[id], keeper, taken: [], done: [] }])
) as Record<PresetId, LabTank>;

/** A preset nobody has touched, with its last thirty days, or all it has. */
export const freshTank = (id: PresetId): LabTank => FRESH[id];

const recorded = (earlier: History, later: History): History => lastSamples(joinHistory(earlier, later), KEPT_SAMPLES);

export const carried = (tank: LabTank, { state, history, hour }: Lived): LabTank => ({
  ...tank,
  state: { ...state, logs: state.logs.slice(-KEPT_LOGS) },
  history: recorded(tank.history, history),
  hour,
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
  if (HANDS[reach.hand].leavesBehind) return { ...tank, state, keeper: fromDayOne(tank.keeper), history: historyOf(state, DEFAULT_CONFIG), hour: null, done: [entry] };
  const now = historyOf(state, DEFAULT_CONFIG, state.logs.slice(before.logs.length));
  return { ...tank, state, history: recorded(history, now), done: [...tank.done, entry] };
}

/** Bump when the shape of a saved tank changes. What the engine keeps in one has its own version beside it. */
export const SAVE_VERSION = 3;

export interface SavedTank {
  save: number;
  engine: number;
  tank: LabTank;
}

export const toSave = (tank: LabTank): SavedTank => ({ save: SAVE_VERSION, engine: STATE_VERSION, tank });

/** The tank a save holds, or nothing where another version of the lab or the engine wrote it. */
export const fromSave = (saved: SavedTank | undefined): LabTank | null =>
  saved?.save === SAVE_VERSION && saved.engine === STATE_VERSION ? saved.tank : null;
