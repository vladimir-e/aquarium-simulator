/**
 * Auto Top-Off (ATO) equipment - automatically restores water level.
 *
 * ATO monitors water level and tops off when level drops below 99% of capacity.
 * Restores water to exactly 100% in a single tick.
 *
 * When adding water:
 * - Temperature blends toward tap water temperature
 * - Dissolved gases blend with tap water concentrations (saturated O2, atmospheric CO2)
 * - Tap water brings its hardness, so topping off evaporation creeps KH and GH up
 * - With mass-based nitrogen storage, ppm auto-decreases (no mass change needed)
 */

import type { Effect } from '../core/effects.js';
import type { SimulationState } from '../state.js';
import { blendTemperature, blendConcentration } from '../core/blending.js';
import { getGhMass, getKhMass } from '../resources/helpers.js';
import { calculateO2Saturation } from '../systems/gas-exchange.js';
import { gasExchangeDefaults } from '../config/gas-exchange.js';

/**
 * Water level threshold as fraction of capacity.
 * ATO triggers when water level falls below this threshold.
 */
export const WATER_LEVEL_THRESHOLD = 0.99;

/** Litres the ATO adds this tick: back to full once the level has dropped past its threshold. */
export function atoRefill({ enabled }: SimulationState['equipment']['ato'], water: number, capacity: number): number {
  return enabled && water < capacity * WATER_LEVEL_THRESHOLD ? capacity - water : 0;
}

/**
 * Process ATO: if water is below threshold, returns effects to top off to 100%
 * with temperature blending.
 */
export function atoUpdate(state: SimulationState): Effect[] {
  const waterLevel = state.resources.water;
  const waterToAdd = atoRefill(state.equipment.ato, waterLevel, state.tank.capacity);
  if (waterToAdd <= 0) return [];

  const tapTemp = state.environment.tapWaterTemperature;
  const currentTemp = state.resources.temperature;
  const blendedTemp = blendTemperature(
    currentTemp,
    waterLevel,
    tapTemp,
    waterToAdd
  );
  const tempDelta = blendedTemp - currentTemp;

  // Calculate O2/CO2 blending
  // Tap water comes saturated with O2 (at tap temp) and at atmospheric CO2
  const tapO2Saturation = calculateO2Saturation(tapTemp);
  const tapCo2 = gasExchangeDefaults.atmosphericCo2;

  const blendedO2 = blendConcentration(
    state.resources.oxygen,
    waterLevel,
    tapO2Saturation,
    waterToAdd
  );
  const o2Delta = blendedO2 - state.resources.oxygen;

  const blendedCo2 = blendConcentration(
    state.resources.co2,
    waterLevel,
    tapCo2,
    waterToAdd
  );
  const co2Delta = blendedCo2 - state.resources.co2;

  const tapKhMass = getKhMass(state.environment.tapKh, waterToAdd);
  const tapGhMass = getGhMass(state.environment.tapGh, waterToAdd);

  const effects: Effect[] = [
    {
      tier: 'immediate',
      resource: 'water',
      delta: waterToAdd,
      source: 'ato',
    },
  ];

  // Only add temperature effect if there's an actual change
  if (tempDelta !== 0) {
    effects.push({
      tier: 'immediate',
      resource: 'temperature',
      delta: tempDelta,
      source: 'ato',
    });
  }

  // Add O2 effect if there's a change
  if (Math.abs(o2Delta) > 0.001) {
    effects.push({
      tier: 'immediate',
      resource: 'oxygen',
      delta: o2Delta,
      source: 'ato',
    });
  }

  // Add CO2 effect if there's a change
  if (Math.abs(co2Delta) > 0.001) {
    effects.push({
      tier: 'immediate',
      resource: 'co2',
      delta: co2Delta,
      source: 'ato',
    });
  }

  if (tapKhMass > 0) {
    effects.push({
      tier: 'immediate',
      resource: 'kh',
      delta: tapKhMass,
      source: 'ato',
    });
  }

  if (tapGhMass > 0) {
    effects.push({
      tier: 'immediate',
      resource: 'gh',
      delta: tapGhMass,
      source: 'ato',
    });
  }

  return effects;
}
