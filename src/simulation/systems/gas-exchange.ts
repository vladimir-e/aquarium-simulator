/**
 * Gas exchange — O2 and CO2 crossing between the water and the air, by
 * two-film theory: at `k · A · (saturation − level)`, in either direction.
 *
 * The hour's exchange runs in halves, one before anything else touches the
 * water and one after everything has, so what the tank adds and draws lands
 * mid-hour, and a steady source levels off where it meets the escape.
 */

import type { Effect, EffectTier } from '../core/effects.js';
import type { SimulationState } from '../state.js';
import type { TunableConfig } from '../config/index.js';
import type { GasExchangeConfig } from '../config/gas-exchange.js';
import { CM3_PER_LITER, filmVelocity } from '../core/film.js';
import { calculateCo2Saturation, calculateO2Saturation } from '../core/gases.js';
import { calculateWaterSurface } from '../core/geometry.js';
import { hourlyDraw } from '../core/kinetics.js';

export type Gas = 'oxygen' | 'co2';

/** CO₂'s transfer velocity over oxygen's: surface renewal goes by the root of diffusivity, 1.92 against 2.10×10⁻⁵ cm²/s at 25 °C. */
export const CO2_VELOCITY_RATIO = Math.sqrt(1.92 / 2.1);

const SOURCE: Record<Gas, string> = { oxygen: 'gas-exchange-o2', co2: 'gas-exchange-co2' };

/** Share of its gap to saturation each gas closes per hour, first-order: across the surface, and through an air pump's bubbles. */
export function exchangeRates(
  { resources, tank }: Pick<SimulationState, 'resources' | 'tank'>,
  config: GasExchangeConfig
): Record<Gas, number> {
  if (resources.water <= 0) return { oxygen: 0, co2: 0 };
  const velocity = filmVelocity(resources.flow / tank.capacity, config);
  const surface = (velocity * calculateWaterSurface(tank.capacity)) / CM3_PER_LITER;
  const bubbles = config.bubbleTransfer * resources.airFlow;
  const oxygen = (surface + bubbles) / resources.water;
  return { oxygen, co2: oxygen * CO2_VELOCITY_RATIO };
}

/** mg/L of each gas water this warm holds in balance with the room's air. */
export function gasSaturation(temperature: number, config: GasExchangeConfig): Record<Gas, number> {
  return { oxygen: calculateO2Saturation(temperature), co2: calculateCo2Saturation(temperature, config.airCo2) };
}

/** What half an hour under the air moves of both gases. */
export function halfHourExchange(state: SimulationState, tier: EffectTier, config: TunableConfig): Effect[] {
  const { resources } = state;
  const rates = exchangeRates(state, config.gasExchange);
  const saturation = gasSaturation(resources.temperature, config.gasExchange);
  return (['oxygen', 'co2'] as const).flatMap((gas) => {
    const delta = (saturation[gas] - resources[gas]) * hourlyDraw(rates[gas] / 2);
    return delta === 0 ? [] : [{ tier, resource: gas, delta, source: SOURCE[gas] }];
  });
}
