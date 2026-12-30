/**
 * Oxygen resource - dissolved O2 stored as concentration (mg/L).
 *
 * Essential for fish and beneficial bacteria. Healthy levels > 6 mg/L,
 * critical levels < 4 mg/L. Crosses to and from the air toward the saturation
 * its temperature sets.
 */

import type { ResourceDefinition } from './types.js';

export const OxygenResource: ResourceDefinition<'oxygen'> = {
  key: 'oxygen',
  unit: 'mg/L',
  bounds: { min: 0, max: Infinity },
  defaultValue: 0, // Filled in balance with the air at its starting temperature
  precision: 1,
  format: (value: number) => `${value.toFixed(1)} mg/L`,
  // Safe range: healthy oxygen levels
  safeRange: { min: 6, max: 14 },
  // Stress range: fish survive but stressed
  stressRange: { min: 4, max: 6 },
};
