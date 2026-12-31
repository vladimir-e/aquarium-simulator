import { records, states } from 'virtual:grown';
import type { SimulationState } from '../../index.js';
import { PRESETS, type PresetId } from '../../presets/index.js';
import type { LabTank } from '../terms.js';
import type { GrownTank } from './grow.js';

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
