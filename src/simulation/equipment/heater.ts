/**
 * Heater equipment - maintains tank temperature at target.
 *
 * The heater and temperature drift formulas share constants to ensure
 * realistic equilibrium behavior. An underpowered heater will plateau
 * below target (realistic).
 *
 * Calibration: 1.3 W/L achieves ~5.5°C rise above room temp at equilibrium.
 */

import { produce } from 'immer';
import type { Effect } from '../core/effects.js';
import type { SimulationState } from '../state.js';
import { STOCKS } from '../resources/index.js';
import { isPowered } from './power.js';
import { REFERENCE_VOLUME, VOLUME_EXPONENT } from '../systems/temperature-drift.js';

/** °C a thermostat can be set to: what the tank's water can be held at. */
export const HEATER_TARGETS: readonly [min: number, max: number] = [STOCKS.temperature.bounds.min, STOCKS.temperature.bounds.max];

/**
 * Calculates the heating rate for one tick (1 hour).
 *
 * Returns 0 for invalid inputs (zero/negative volume or wattage).
 */
/** Common heater wattage options for UI selection */
export const HEATER_WATTAGE_OPTIONS: number[] = [50, 100, 200, 300, 500, 1000];

export function calculateHeatingRate(
  wattage: number,
  waterVolume: number
): number {
  if (waterVolume <= 0 || wattage <= 0) {
    return 0;
  }

  const volumeScale = Math.pow(REFERENCE_VOLUME / waterVolume, VOLUME_EXPONENT);
  return (wattage / waterVolume) * volumeScale;
}

/**
 * Updates the heater state and generates heating effects.
 * Returns a tuple of [effects, updated heater isOn state].
 */
export function heaterUpdate(state: SimulationState): {
  effects: Effect[];
  isOn: boolean;
} {
  const { heater } = state.equipment;
  const currentTemp = state.resources.temperature;
  const waterVolume = state.resources.water;

  // Without power, do nothing
  if (!isPowered(heater)) {
    return { effects: [], isOn: false };
  }

  // If at or above target, turn off
  if (currentTemp >= heater.targetTemperature) {
    return { effects: [], isOn: false };
  }

  // Below target - heat up
  const heatingRate = calculateHeatingRate(heater.wattage, waterVolume);
  const tempGap = heater.targetTemperature - currentTemp;
  const delta = Math.min(heatingRate, tempGap); // Don't overshoot

  return {
    effects: [
      {
        resource: 'temperature',
        delta,
        cause: 'heater',
      },
    ],
    isOn: true,
  };
}

/**
 * Applies heater state changes (isOn) to the simulation state.
 */
export function applyHeaterStateChange(
  state: SimulationState,
  isOn: boolean
): SimulationState {
  if (state.equipment.heater.isOn === isOn) {
    return state;
  }

  return produce(state, (draft) => {
    draft.equipment.heater.isOn = isOn;
  });
}
