/**
 * Iron resource - Fe stored as mass in mg.
 * Essential plant micronutrient. Comes from fertilizer, the bed, rot and the fish's gills.
 * Represents all micronutrients for simplified model.
 *
 * Display shows derived ppm (mass/water).
 */

import type { ResourceDefinition } from './types.js';
import { getPpm } from './helpers.js';

export const IronResource: ResourceDefinition<'iron'> = {
  key: 'iron',
  unit: 'mg',
  bounds: { min: 0, max: Infinity },
  defaultValue: 0,
  precision: 2,
  format: (massInMg: number, waterLiters?: number) => {
    if (!waterLiters || waterLiters <= 0) return '0.00 ppm';
    const ppm = getPpm(massInMg, waterLiters);
    return `${ppm.toFixed(2)} ppm`;
  },
  // Optimal: 0.1-0.5 ppm for planted tanks
};
