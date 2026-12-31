import type { PresetId } from '../../presets/index.js';

/** What a tank is called on its label. */
export const NAMES: Record<PresetId, string> = {
  bare: 'Bare tank',
  'starter-kit': 'Starter kit',
  'nano-shrimp': 'Shrimp nano',
  'low-tech-planted': 'Low-tech planted',
  'aquascape-start': 'New aquascape',
  'high-tech': 'High-tech planted',
  community: 'Community tank',
  overcrowded: 'Overcrowded',
  'daily-changes': 'Too clean',
};

export const SHELVES: readonly { board: number; gap: number; tanks: readonly PresetId[] }[] = [
  { board: 238, gap: 108, tanks: ['bare', 'starter-kit', 'nano-shrimp', 'low-tech-planted', 'aquascape-start'] },
  { board: 430, gap: 32, tanks: ['high-tech', 'community', 'overcrowded', 'daily-changes'] },
];
