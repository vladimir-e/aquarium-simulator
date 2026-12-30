/**
 * Surface resource - the colonisable area open to the tank's water in cm²: glass
 * and hardscape, calculated each tick. The bed's grains and the filter media
 * stand apart from it.
 */

import type { ResourceDefinition } from './types.js';

export const SurfaceResource: ResourceDefinition<'surface'> = {
  key: 'surface',
  unit: 'cm²',
  bounds: { min: 0, max: Infinity },
  defaultValue: 0, // Calculated from equipment
  precision: 0,
  format: (value: number) => `${Math.round(value).toLocaleString()} cm²`,
};
