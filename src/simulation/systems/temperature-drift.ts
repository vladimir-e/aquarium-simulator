/**
 * Temperature drift system - Newton's Law of Cooling.
 *
 * Heat loss is proportional to temperature differential.
 * Smaller tanks change temperature faster due to higher surface-area-to-volume ratio.
 * The water drifts toward the room as it stands this hour, plus what a lit
 * fixture puts into the surface.
 */

import { moved, type Effect } from '../core/effects.js';
import type { SimulationState } from '../state.js';
import { getLightOutput } from '../equipment/light.js';
import { getHourOfDay, HOURS_PER_DAY } from '../core/clock.js';
import { STOCKS } from '../resources/index.js';

/** °C/hr per °C of differential, at the reference volume. */
export const COOLING_COEFFICIENT = 0.132;

/** Litres `COOLING_COEFFICIENT` is quoted at. */
export const REFERENCE_VOLUME = 100;

/** Power the cooling scales with volume at, off the surface-area-to-volume ratio. */
export const VOLUME_EXPONENT = 1 / 3;

/** How far the room runs above its mean in the late afternoon, and below it before dawn, °C. */
// A heated house drifts 3–5 °F between its warm afternoon and cold small
// hours; ±1.25 °C is 4.5 °F end to end.
export const ROOM_DAILY_SWING = 1.25;

/** Degrees a lit fixture raises the temperature the water settles toward, per PAR at the surface. */
// Light heats the surface in proportion to its flux and the surface sheds
// it in proportion to its area, so the warming a fixture holds is set by
// PAR alone, whatever the tank. A 120 PAR high-tech fixture settles 1.2 °C
// over the room; an LED at 40, under half a degree.
export const LIGHT_WARMING_PER_PAR = 0.01;

const WARMEST_HOUR = 17;

/** The temperature the water is drifting toward this hour, none that water cannot be held at. */
export function ambientTemperature(state: SimulationState): number {
  const { min, max } = STOCKS.temperature.bounds;
  const hour = getHourOfDay(state);
  const room =
    state.environment.roomTemperature +
    ROOM_DAILY_SWING * Math.cos((2 * Math.PI * (hour - WARMEST_HOUR)) / HOURS_PER_DAY);
  return Math.max(min, Math.min(max, room + LIGHT_WARMING_PER_PAR * getLightOutput(state.equipment.light, hour)));
}

/**
 * Calculates the temperature drift toward room temperature for one tick (1 hour).
 */
export function calculateTemperatureDrift(waterTemp: number, roomTemp: number, waterVolume: number): number {
  const deltaT = waterTemp - roomTemp;

  if (deltaT === 0) {
    return 0;
  }

  const volumeScale = Math.pow(REFERENCE_VOLUME / waterVolume, VOLUME_EXPONENT);
  const coolingRate = COOLING_COEFFICIENT * Math.abs(deltaT) * volumeScale;

  // Drift toward room temp, but don't overshoot
  const drift = -Math.sign(deltaT) * Math.min(Math.abs(deltaT), coolingRate);

  return drift;
}

export function temperatureDrift(state: SimulationState): Effect[] {
  const { temperature, water } = state.resources;
  return moved('temperature', calculateTemperatureDrift(temperature, ambientTemperature(state), water), { cause: 'temperature-drift' });
}
