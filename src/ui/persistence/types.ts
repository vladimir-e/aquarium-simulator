/**
 * Types for the persistence system.
 * Defines the structure of data saved to localStorage.
 */

import type {
  Tank,
  Resources,
  Environment,
  Equipment,
  Plant,
  Fish,
  Clutch,
  Colony,
  Blooms,
  AlertState,
} from '../../simulation/state.js';
import type { PresetId } from '../../presets/authoring.js';
import type { RngState } from '../../simulation/core/rng.js';
import type { VerbId, VerbSettings } from '../actions/verbs.js';
import type { SpeedPreset } from '../run/speed.js';
import type { TunableConfig } from '../../simulation/config/index.js';

/**
 * The version of what the console saves around the tank: the envelope, the
 * preset it came from and the preferences. The tank and its tunables are the
 * engine's, checked against its `STATE_VERSION`. A save at another version of
 * either is discarded, not migrated.
 */
export const PERSISTENCE_VERSION = 45;

/**
 * Storage key for the unified persisted state.
 */
export const STORAGE_KEY = 'aquarium-state';

/**
 * Simulation state subset that gets persisted.
 * Logs are NOT persisted - they start fresh each session.
 */
export interface PersistedSimulation {
  tick: number;
  tank: Tank;
  resources: Resources;
  environment: Environment;
  equipment: Equipment;
  plants: Plant[];
  fish: Fish[];
  colonies: Colony[];
  clutches: Clutch[];
  algae: Blooms;
  rng: RngState;
  alertState: AlertState;
  /** The preset it was opened from, whose keeper runs it forward */
  currentPreset: PresetId;
}

/**
 * UI preferences that get persisted.
 */
export interface PersistedUI {
  units: 'metric' | 'imperial';
  tunablesOpen: boolean;
  /** Whether the timeline spine is expanded to its tracks. */
  spineOpen: boolean;
  /** What the keeper has chosen but not yet done, and the verb Act is named for. */
  acts: { settings: VerbSettings; promoted: VerbId | null };
  speed: SpeedPreset;
}

/**
 * Complete persisted state structure.
 */
export interface PersistedState {
  version: number;
  /** The engine's `STATE_VERSION` the tank and its tunables were saved at. */
  stateVersion: number;
  simulation: PersistedSimulation;
  tunableConfig: TunableConfig;
  ui: PersistedUI;
}
