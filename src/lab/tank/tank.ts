import { DEFAULT_CONFIG, STATE_VERSION, type SimulationState } from '../../index.js';
import { historyOf, joinHistory, lastSamples, type History, type Keeper, type Run } from '../../keeper/index.js';
import { openPreset, type PresetId } from '../../presets/index.js';

/** A tank someone has open: the tank itself, who looks after it, and what has been recorded of it since it was. */
export interface LabTank {
  state: SimulationState;
  keeper: Keeper;
  history: History;
}

/** Sixty days of eight samples. */
const KEPT_SAMPLES = 480;

export function freshTank(id: PresetId): LabTank {
  const { state, keeper } = openPreset(id);
  return { state, keeper, history: historyOf(state, DEFAULT_CONFIG) };
}

export const carried = (tank: LabTank, { state, history }: Run): LabTank => ({
  ...tank,
  state,
  history: lastSamples(joinHistory(tank.history, history), KEPT_SAMPLES),
});

/** Bump when the shape of a saved tank changes. What the engine keeps in one has its own version beside it. */
export const SAVE_VERSION = 1;

export interface SavedTank {
  save: number;
  engine: number;
  tank: LabTank;
}

export const toSave = (tank: LabTank): SavedTank => ({ save: SAVE_VERSION, engine: STATE_VERSION, tank });

/** The tank a save holds, or nothing where another version of the lab or the engine wrote it. */
export const fromSave = (saved: SavedTank | undefined): LabTank | null =>
  saved?.save === SAVE_VERSION && saved.engine === STATE_VERSION ? saved.tank : null;
