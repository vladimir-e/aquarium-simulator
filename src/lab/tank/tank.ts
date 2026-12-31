import { records, states } from 'virtual:grown';
import { DEFAULT_CONFIG, STATE_VERSION, type SimulationState } from '../../index.js';
import { historyOf, joinHistory, lastSamples, type History, type Keeper } from '../../keeper/index.js';
import { PRESETS, type PresetId } from '../../presets/index.js';
import type { GrownTank } from '../grow/grow.js';
import type { Lived } from '../hands/keeping.js';
import { HANDS, reached, titleOf } from '../hands/index.js';
import type { Done, LabTank, Reach } from '../terms.js';
import { handedOn } from './hour.js';
import { KEPT_SAMPLES } from './sampling.js';

/** Entries of the engine's log a tank is carried with. Nothing here reads them, and all of them cross to the worker and back with every beat. */
export const KEPT_LOGS = 100;

/** A preset nobody has touched, as it stands: all the shelf needs to draw it. */
export const freshState = (id: PresetId): SimulationState => (states as Record<PresetId, SimulationState>)[id];

const opened = new Map<PresetId, LabTank>();
const opening = new Map<PresetId, Promise<LabTank>>();

/** Loads what is on record of a preset: its last thirty days, or all it has. One that fails can be asked for again. */
export function openFresh(id: PresetId): Promise<LabTank> {
  const load = async (): Promise<LabTank> => {
    const { default: record } = await records[id]!();
    const { keeper } = PRESETS.find((preset) => preset.id === id)!;
    const tank: LabTank = { state: freshState(id), ...(record as Omit<GrownTank, 'state'>), keeper, taken: [], done: [] };
    opened.set(id, tank);
    return tank;
  };
  const asked =
    opening.get(id) ??
    load().catch((error: unknown) => {
      opening.delete(id);
      throw error;
    });
  opening.set(id, asked);
  return asked;
}

export const openedFresh = (id: PresetId): LabTank | null => opened.get(id) ?? null;

/** A preset nobody has touched, once its record is open. */
export function freshTank(id: PresetId): LabTank {
  const tank = opened.get(id);
  if (!tank) throw new Error(`${id} is read before its record is open`);
  return tank;
}

const names = new WeakMap<LabTank, string>();
let named = 0;
/** Tells a tank as it stands from every other, and from itself at any other time. */
export function nameOf(tank: LabTank): string {
  const name = names.get(tank) ?? `${named++}`;
  names.set(tank, name);
  return name;
}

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
  return { ...tank, state, history: recorded(history, now), hour: tank.hour && handedOn(tank.hour, before, state), done: [...tank.done, entry] };
}

/** Bump when the shape of a saved tank changes. What the engine keeps in one has its own version beside it. */
export const SAVE_VERSION = 5;

export interface SavedTank {
  save: number;
  engine: number;
  tank: LabTank;
}

export const toSave = (tank: LabTank): SavedTank => ({ save: SAVE_VERSION, engine: STATE_VERSION, tank });

/** The tank a save holds, or nothing where another version of the lab or the engine wrote it. */
export const fromSave = (saved: SavedTank | undefined): LabTank | null =>
  saved?.save === SAVE_VERSION && saved.engine === STATE_VERSION ? saved.tank : null;
