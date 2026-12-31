import type { PresetId } from '../../presets/index.js';

/** What a tank is called on its label, and the one thing to know about how it is kept. */
export const CAPTIONS: Record<PresetId, { name: string; line: string }> = {
  bare: { name: 'Bare tank', line: 'Tap water and nothing else' },
  'starter-kit': { name: 'Starter kit', line: 'Stocked on its second day' },
  'nano-shrimp': { name: 'Shrimp nano', line: 'Cherry shrimp among the ferns' },
  'low-tech-planted': { name: 'Low-tech planted', line: 'Soil, swords, a modest light' },
  'aquascape-start': { name: 'New aquascape', line: 'Just planted, no fish yet' },
  'high-tech': { name: 'High-tech planted', line: 'CO₂, bright light and a carpet' },
  community: { name: 'Community tank', line: 'Settled, forgives a missed week' },
  overcrowded: { name: 'Overcrowded', line: 'Three tanks of fish in one' },
  'daily-changes': { name: 'Too clean', line: 'Half its water new every day' },
};

export const SHELVES: readonly { board: number; gap: number; tanks: readonly PresetId[] }[] = [
  { board: 238, gap: 108, tanks: ['bare', 'starter-kit', 'nano-shrimp', 'low-tech-planted', 'aquascape-start'] },
  { board: 430, gap: 32, tanks: ['high-tech', 'community', 'overcrowded', 'daily-changes'] },
];
