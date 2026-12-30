/**
 * CO2 resource - dissolved carbon dioxide stored as concentration (mg/L).
 *
 * Plants use CO2 for photosynthesis. Air alone holds ~0.6 mg/L in the
 * water, and what breathes and rots there holds it above that; keepers treat
 * past 40 mg/L as too much.
 */

import type { ResourceDefinition } from './types.js';

export const Co2Resource: ResourceDefinition<'co2'> = {
  key: 'co2',
  unit: 'mg/L',
  bounds: { min: 0, max: Infinity },
  defaultValue: 0, // Filled from the tap
  precision: 1,
  format: (value: number) => `${value.toFixed(1)} mg/L`,
  // Safe range: optimal for planted tanks without harming fish
  safeRange: { min: 10, max: 30 },
  // Stress range: low CO2 (plants struggle) or high (fish stress)
  stressRange: { min: 5, max: 10 },
};
