import type { SimulationState } from '../../simulation/index.js';
import { openPreset, type PresetId } from '../../presets/index.js';

/** The tank a preset opens, for a test with no chunk to wait for. */
export const presetTank = (id: PresetId): SimulationState => openPreset(id).state;
