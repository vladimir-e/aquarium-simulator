/** Colony resources - the nitrifiers, each kind a population in each habitat. */

import type { ColonyKey, ResourceDefinition } from './types.js';

const colony = <K extends ColonyKey>(key: K): ResourceDefinition<K> => ({
  key,
  unit: 'units',
  bounds: { min: 0, max: Infinity },
  defaultValue: 0,
  precision: 0,
  format: (value: number) => `${Math.round(value)} units`,
});

/** Every nitrifier's stock in every habitat. */
export const COLONY_RESOURCES = {
  surfaceNitrosomonas: colony('surfaceNitrosomonas'),
  surfaceComammox: colony('surfaceComammox'),
  surfaceNob: colony('surfaceNob'),
  bedNitrosomonas: colony('bedNitrosomonas'),
  bedComammox: colony('bedComammox'),
  bedNob: colony('bedNob'),
  mediaNitrosomonas: colony('mediaNitrosomonas'),
  mediaComammox: colony('mediaComammox'),
  mediaNob: colony('mediaNob'),
} as const satisfies { [K in ColonyKey]: ResourceDefinition<K> };
