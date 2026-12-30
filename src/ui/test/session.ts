import type { SimulationState } from '../../simulation/index.js';
import { DEFAULT_CONFIG } from '../../simulation/config/index.js';
import type { PresetId } from '../../presets/index.js';
import { DEFAULT_SETTINGS } from '../actions/verbs.js';
import {
  PERSISTENCE_VERSION,
  STORAGE_KEY,
  type PersistedSimulation,
  type PersistedState,
} from '../persistence/types.js';

/** Leaves a tank in storage as a visit would, for the next render to resume. */
export function seedSession(
  { logs: _logs, ...state }: SimulationState,
  presetId: PresetId,
  overrides: Partial<PersistedSimulation> = {}
): void {
  const persisted: PersistedState = {
    version: PERSISTENCE_VERSION,
    simulation: { ...state, currentPreset: presetId, ...overrides },
    tunableConfig: DEFAULT_CONFIG,
    ui: { units: 'metric', tunablesOpen: false, spineOpen: false, acts: { settings: DEFAULT_SETTINGS, promoted: null }, speed: '1h' },
  };
  globalThis.localStorage.setItem(STORAGE_KEY, JSON.stringify(persisted));
}
