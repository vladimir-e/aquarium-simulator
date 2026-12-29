/**
 * CO2 resource - dissolved carbon dioxide stored as concentration (mg/L).
 *
 * Plants use CO2 for photosynthesis. Level with a room's air at ~1 mg/L;
 * keepers treat past 40 mg/L as too much. Equilibrates toward the room's
 * level via gas exchange (off-gassing).
 */

import type { ResourceDefinition } from './types.js';

export const Co2Resource: ResourceDefinition<'co2'> = {
  key: 'co2',
  unit: 'mg/L',
  bounds: { min: 0, max: 100 },
  // Water level with a room's air at 25 °C; a tank starts on its tap's, off Henry's law.
  defaultValue: 1.2,
  precision: 1,
  format: (value: number) => `${value.toFixed(1)} mg/L`,
};
