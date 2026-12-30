import type { SimulationState } from '../simulation/index.js';
import type { Keeper } from '../keeper/index.js';
import bare from './grown/bare.json' with { type: 'json' };
import starterKit from './grown/starter-kit.json' with { type: 'json' };
import aquascapeStart from './grown/aquascape-start.json' with { type: 'json' };
import community from './grown/community.json' with { type: 'json' };
import lowTechPlanted from './grown/low-tech-planted.json' with { type: 'json' };
import nanoShrimp from './grown/nano-shrimp.json' with { type: 'json' };
import highTech from './grown/high-tech.json' with { type: 'json' };
import overcrowded from './grown/overcrowded.json' with { type: 'json' };
import dailyChanges from './grown/daily-changes.json' with { type: 'json' };
import { PRESETS, type PresetId } from './roster.js';

const GROWN: Record<PresetId, { state: unknown }> = {
  bare,
  'starter-kit': starterKit,
  'aquascape-start': aquascapeStart,
  community,
  'low-tech-planted': lowTechPlanted,
  'nano-shrimp': nanoShrimp,
  'high-tech': highTech,
  overcrowded,
  'daily-changes': dailyChanges,
};

export interface OpenedPreset {
  state: SimulationState;
  keeper: Keeper;
}

/** A preset's tank as it was grown and saved, and the keeper it is handed over with. Every opening is its own tank. */
export function openPreset(id: PresetId): OpenedPreset {
  const preset = PRESETS.find((p) => p.id === id);
  if (preset === undefined) throw new Error(`Unknown preset "${id}". Known: ${PRESETS.map((p) => p.id).join(', ')}`);
  return structuredClone({ state: GROWN[id].state as SimulationState, keeper: preset.keeper });
}
