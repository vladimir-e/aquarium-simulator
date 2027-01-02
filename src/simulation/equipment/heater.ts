/**
 * Heater equipment - maintains tank temperature at target.
 *
 * The heater and temperature drift scale with the water's volume alike, so an
 * underpowered heater plateaus below its target.
 *
 * Calibration: 1.3 W/L achieves ~5.5°C rise above room temp at equilibrium.
 */

import type { Effect } from '../core/effects.js';
import { volumeScale } from '../core/heat.js';
import type { SimulationState } from '../state.js';
import { STOCKS } from '../resources/index.js';
import { isPowered } from './power.js';

/** °C a thermostat can be set to: what the tank's water can be held at. */
export const HEATER_TARGETS: readonly [min: number, max: number] = [STOCKS.temperature.bounds.min, STOCKS.temperature.bounds.max];

/** Common heater wattage options for UI selection */
export const HEATER_WATTAGE_OPTIONS: number[] = [50, 100, 200, 300, 500, 1000];

/** °C an hour a heater warms this much water by: 0 with no water or no watts. */
export function calculateHeatingRate(wattage: number, waterVolume: number): number {
  if (waterVolume <= 0 || wattage <= 0) return 0;
  return (wattage / waterVolume) * volumeScale(waterVolume);
}

/** Heat while the water is under target, up to it and no further. */
export function heaterUpdate({ equipment: { heater }, resources: { temperature, water } }: SimulationState): Effect[] {
  if (!isPowered(heater) || temperature >= heater.targetTemperature) return [];
  const delta = Math.min(calculateHeatingRate(heater.wattage, water), heater.targetTemperature - temperature);
  return [{ resource: 'temperature', delta, cause: 'heater' }];
}
