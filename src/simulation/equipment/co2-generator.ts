/**
 * CO2 Generator equipment - injects CO2 into the tank for planted aquariums.
 *
 * CO2 injection:
 * - Configurable bubble rate (0.5-5.0 bps)
 * - Schedule-based operation (like lights)
 * - Meters a mass into the water the tank is holding, so an evaporated tank
 *   reads a higher concentration off the same bubble rate
 *
 * The injected CO2 will naturally off-gas via the gas exchange system,
 * reaching equilibrium based on injection rate vs off-gassing rate.
 */

import { getHourOfDay } from '../core/clock.js';
import type { Effect } from '../core/effects.js';
import type { SimulationState } from '../state.js';
import { isScheduleActive } from '../core/schedule.js';
import { isPowered } from './power.js';
import { getPpm } from '../resources/index.js';

/**
 * mg of CO2 one bubble carries: a bubble-counter bubble is ~0.1 mL, and CO2
 * at room temperature and pressure weighs 1.8 mg/mL. At 1 bps for 8 hours a
 * day that empties a 5 lb cylinder in about fourteen months.
 */
const CO2_PER_BUBBLE = 0.18;

/** mg of CO2 per hour that one bubble per second delivers. */
export const CO2_MASS_RATE = CO2_PER_BUBBLE * 3600;

/** Bubbles per second. */
export const BUBBLE_RATE_OPTIONS = [0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5, 4.0, 4.5, 5.0] as const;

export type BubbleRate = (typeof BUBBLE_RATE_OPTIONS)[number];

/** mg/L of CO₂ an hour of these bubbles a second puts into this many litres. */
export function calculateCo2Injection(bubbleRate: number, waterVolume: number): number {
  return getPpm(bubbleRate * CO2_MASS_RATE, waterVolume);
}

/** CO₂ into the water the tank is holding, each hour of its schedule. */
export function co2GeneratorUpdate(state: SimulationState): Effect[] {
  const { co2Generator } = state.equipment;
  if (!isPowered(co2Generator) || !isScheduleActive(getHourOfDay(state), co2Generator.schedule)) return [];
  return [{ resource: 'co2', delta: calculateCo2Injection(co2Generator.bubbleRate, state.resources.water), cause: 'co2-generator' }];
}
