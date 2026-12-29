/**
 * Evaporation system - water loss across the open surface.
 *
 * Evaporation is a surface flux: the vapour-pressure deficit between the film
 * of saturated air on the water and the room's air, times the surface, held
 * back by the lid. A shallow tank therefore loses a larger share of itself
 * than a deep one, and a tank cooler than its room's dew point loses nothing.
 */

import type { Effect } from '../core/effects.js';
import type { SimulationState, LidType } from '../state.js';
import type { System } from './types.js';
import type { TunableConfig } from '../config/index.js';
import { type EvaporationConfig, evaporationDefaults } from '../config/evaporation.js';
import { calculateFloorArea } from '../core/geometry.js';

/**
 * Evaporation multipliers based on lid type.
 * Controls how much the lid reduces evaporation.
 */
export const LID_MULTIPLIERS: Record<LidType, number> = {
  none: 1.0, // Full evaporation (100%)
  mesh: 0.75, // Reduced evaporation (75%)
  full: 0.25, // Minimal evaporation (25%)
  sealed: 0.0, // No evaporation (0%)
};

/**
 * Gets the evaporation multiplier for a given lid type.
 */
export function getLidMultiplier(lidType: LidType): number {
  return LID_MULTIPLIERS[lidType];
}

const CM2_PER_M2 = 10_000;

/** Saturation vapour pressure of water at `temperature` °C, kPa — the Magnus fit, within 0.5 % of the steam tables across the aquarium band. */
export function saturationVapourPressure(temperature: number): number {
  return 0.61094 * Math.exp((17.625 * temperature) / (temperature + 243.04));
}

/**
 * kPa of vapour pressure driving water off the surface: saturated at the
 * water's temperature against the room's air at its humidity. Zero once the
 * water is at or under the room's dew point.
 */
export function vapourDeficit(
  waterTemp: number,
  roomTemp: number,
  config: EvaporationConfig = evaporationDefaults
): number {
  return Math.max(
    0,
    saturationVapourPressure(waterTemp) - config.roomHumidity * saturationVapourPressure(roomTemp)
  );
}

/** Litres a day the tank's surface gives up under this lid, while it has water to give. */
function dailyLoss(
  capacity: number,
  waterTemp: number,
  roomTemp: number,
  lidType: LidType,
  config: EvaporationConfig
): number {
  const surface = calculateFloorArea(capacity) / CM2_PER_M2;
  return config.transferRate * vapourDeficit(waterTemp, roomTemp, config) * surface * getLidMultiplier(lidType);
}

/**
 * The share of a full tank lost per day, as a percentage.
 * Used for UI display purposes.
 */
export function calculateEvaporationRatePerDay(
  capacity: number,
  waterTemp: number,
  roomTemp: number,
  lidType: LidType = 'none',
  config: EvaporationConfig = evaporationDefaults
): number {
  if (capacity <= 0) return 0;
  return (dailyLoss(capacity, waterTemp, roomTemp, lidType, config) / capacity) * 100;
}

/**
 * Litres evaporated in one tick (1 hour). The surface is the box's, whatever
 * the level, so the loss does not shrink with the water — a tank's last
 * litres leave in the hour that dries it.
 */
export function calculateEvaporation(
  waterLevel: number,
  capacity: number,
  waterTemp: number,
  roomTemp: number,
  lidType: LidType = 'none',
  config: EvaporationConfig = evaporationDefaults
): number {
  if (waterLevel <= 0) return 0;
  return Math.min(waterLevel, dailyLoss(capacity, waterTemp, roomTemp, lidType, config) / 24);
}

export const evaporationSystem = {
  id: 'evaporation',
  tier: 'immediate',

  update(state: SimulationState, config: TunableConfig): Effect[] {
    const waterLevel = state.resources.water;
    const waterTemp = state.resources.temperature;
    const roomTemp = state.environment.roomTemperature;
    const lidType = state.equipment.lid.type;

    const evapAmount = calculateEvaporation(
      waterLevel,
      state.tank.capacity,
      waterTemp,
      roomTemp,
      lidType,
      config.evaporation
    );

    if (evapAmount === 0) {
      return [];
    }

    return [
      {
        tier: 'immediate',
        resource: 'water',
        delta: -evapAmount,
        source: 'evaporation',
      },
    ];
  },
} satisfies System;
