/**
 * System interface for core simulation systems.
 */

import type { Effect, EffectTier } from '../core/effects.js';
import type { SimulationState } from '../state.js';
import type { TunableConfig } from '../config/index.js';

export interface System {
  /** Unique identifier for this system */
  id: string;
  /** Which tier this system runs in */
  tier: EffectTier;
  /** The mg/L of O2 it takes over the hour on water its tier leaves at each `oxygen` mg/L, rising with it and nothing from an empty tank. */
  oxygenDraw?: (state: SimulationState, config: TunableConfig) => (oxygen: number) => number;
  /** Generate effects based on current state and config, on the oxygen its tier's draws leave */
  update(state: SimulationState, config: TunableConfig, oxygen: number): Effect[];
}
