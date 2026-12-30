/** Colony resources - the nitrifiers, each guild a population in each habitat. */

import type { ColonyKey, ResourceDefinition } from './types.js';

const colony = <K extends ColonyKey>(key: K): ResourceDefinition<K> => ({
  key,
  unit: 'units',
  bounds: { min: 0, max: Infinity },
  defaultValue: 0,
  precision: 0,
  format: (value: number) => `${Math.round(value)} units`,
});

export const SurfaceAobResource = colony('surfaceAob');
export const SurfaceNobResource = colony('surfaceNob');
export const BedAobResource = colony('bedAob');
export const BedNobResource = colony('bedNob');
export const MediaAobResource = colony('mediaAob');
export const MediaNobResource = colony('mediaNob');
