/**
 * Carbonate hardness — alkalinity stored as mass in mg of CaCO3, so a water
 * change dilutes it and evaporation concentrates it. Read as dKH.
 *
 * Signed, so acid is never lost: water that has taken more acid than its
 * carbonate could spend holds the rest as free protons, which a kit reads as 0.
 */

import type { ResourceDefinition } from './types.js';
import { getDkh, kitDkh } from './helpers.js';

export const KhResource: ResourceDefinition<'kh'> = {
  key: 'kh',
  unit: 'mg',
  bounds: { min: -Infinity, max: Infinity },
  defaultValue: 0,
  precision: 0,
  format: (massInMg: number, waterLiters?: number) =>
    `${kitDkh(getDkh(massInMg, waterLiters ?? 0)).toFixed(1)} dKH`,
};
