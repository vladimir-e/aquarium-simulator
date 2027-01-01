/** What the bed holds, in mg: its nutrients, and the hardness it can still take up. */

import type { BedKey, ResourceDefinition } from './types.js';

const store = <K extends BedKey>(key: K): ResourceDefinition<K> => ({
  key,
  unit: 'mg',
  bounds: { min: 0, max: Infinity },
  defaultValue: 0,
  precision: 0,
  format: (massInMg: number) => `${Math.round(massInMg)} mg`,
});

export const BED_RESOURCES = {
  bedNitrate: store('bedNitrate'),
  bedPhosphate: store('bedPhosphate'),
  bedPotassium: store('bedPotassium'),
  bedIron: store('bedIron'),
  khReserve: store('khReserve'),
} as const satisfies { [K in BedKey]: ResourceDefinition<K> };
