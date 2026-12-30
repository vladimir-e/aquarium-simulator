import type { SimulationState } from '../../simulation/index.js';
import { DEFAULT_CONFIG } from '../../simulation/config/index.js';
import type { PresetId } from '../../presets/index.js';
import { createPersistedState, getDefaultUI } from '../persistence/storage.js';
import { STORAGE_KEY, type PersistedSimulation } from '../persistence/types.js';

/** Leaves a tank in storage as a visit would, for the next render to resume. */
export function seedSession(
  { logs: _logs, ...state }: SimulationState,
  presetId: PresetId,
  overrides: Partial<PersistedSimulation> = {}
): void {
  const persisted = createPersistedState({ ...state, currentPreset: presetId, ...overrides }, DEFAULT_CONFIG, { ...getDefaultUI(), units: 'metric' });
  globalThis.localStorage.setItem(STORAGE_KEY, JSON.stringify(persisted));
}
