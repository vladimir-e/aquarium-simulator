/** What airless rot leaves dissolved in the water, as the oxygen it has yet to take. */

import type { ResourceDefinition } from './types.js';

export const OxygenOwedResource: ResourceDefinition<'oxygenOwed'> = {
  key: 'oxygenOwed',
  unit: 'mg',
  bounds: { min: 0, max: Infinity },
  defaultValue: 0,
  precision: 2,
  format: (massInMg: number) => `${massInMg.toFixed(2)} mg`,
};
