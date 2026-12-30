/**
 * CO2 resource - dissolved carbon dioxide stored as concentration (mg/L).
 *
 * Plants use CO2 for photosynthesis. A lived-in room's air alone holds
 * ~1.2 mg/L in the water, and what breathes and rots there holds it above
 * that; past 30 mg/L it harms fish.
 */

import type { ResourceDefinition } from './types.js';

export const Co2Resource: ResourceDefinition<'co2'> = {
  key: 'co2',
  unit: 'mg/L',
  bounds: { min: 0, max: Infinity },
  defaultValue: 0, // Filled in balance with the room's air at its starting temperature
  precision: 1,
  format: (value: number) => `${value.toFixed(1)} mg/L`,
  // Safe range: optimal for planted tanks without harming fish
  safeRange: { min: 10, max: 30 },
  // Stress range: low CO2 (plants struggle) or high (fish stress)
  stressRange: { min: 5, max: 10 },
};
