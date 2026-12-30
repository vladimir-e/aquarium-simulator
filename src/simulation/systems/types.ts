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
  /** Generate effects based on current state and config, breathing on `oxygen` mg/L: every O2 it takes falls to none with it */
  update(state: SimulationState, config: TunableConfig, oxygen: number): Effect[];
}
