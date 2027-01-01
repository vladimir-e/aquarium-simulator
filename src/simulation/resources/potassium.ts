/**
 * Potassium resource - K stored as mass in mg.
 * Essential plant macronutrient. Comes from fertilizer, the bed, rot and the fish's gills.
 *
 * Display shows derived ppm (mass/water).
 */

import type { ResourceDefinition } from './types.js';
import { getPpm } from './helpers.js';

export const PotassiumResource: ResourceDefinition<'potassium'> = {
  key: 'potassium',
  unit: 'mg',
  bounds: { min: 0, max: Infinity },
  defaultValue: 0,
  precision: 1,
  format: (massInMg: number, waterLiters?: number) => {
    if (!waterLiters || waterLiters <= 0) return '0.0 ppm';
    const ppm = getPpm(massInMg, waterLiters);
    return `${ppm.toFixed(1)} ppm`;
  },
  // Optimal: 5-20 ppm for planted tanks
};
