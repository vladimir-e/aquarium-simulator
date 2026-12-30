/**
 * Gas exchange — O2 and CO2 crossing between the water and the air, by
 * two-film theory: at `k · A · (saturation − level)`, in either direction.
 *
 * Everything else the hour does to a gas lands on it as one steady net source,
 * and the exchange answers that in closed form, so a level closes on
 * `saturation + source / K` at any rate and never passes it.
 */

import type { Effect } from '../core/effects.js';
import type { SimulationState } from '../state.js';
import type { GasExchangeConfig } from '../config/gas-exchange.js';
import { CM3_PER_LITER, filmVelocity } from '../core/film.js';
import { calculateCo2Saturation, calculateO2Saturation, co2PerLitreOfAir, o2PerLitreOfAir } from '../core/gases.js';
import { calculateWaterSurface } from '../core/geometry.js';
import { hourlyDraw, meanOfExp } from '../core/kinetics.js';
import { sum } from '../core/sum.js';

export const GASES = ['oxygen', 'co2'] as const;

export type Gas = (typeof GASES)[number];

/** CO₂'s transfer velocity over oxygen's: surface renewal goes by the root of diffusivity, 1.92 against 2.10×10⁻⁵ cm²/s at 25 °C. */
export const CO2_VELOCITY_RATIO = Math.sqrt(1.92 / 2.1);

const SOURCE: Record<Gas, string> = { oxygen: 'gas-exchange-o2', co2: 'gas-exchange-co2' };

/**
 * Litres of water a litre of air brings to balance on its way up, `transfer`
 * the litres it would if it never filled: a bubble closes on the most it can
 * hold, `perLitreOfAir`, which CO₂ all but reaches and oxygen barely starts on.
 */
function bubbleExchange(transfer: number, perLitreOfAir: number): number {
  return perLitreOfAir * hourlyDraw(transfer / perLitreOfAir);
}

/** Share of its gap to saturation each gas closes per hour, first-order: across the surface, and through an air pump's bubbles. */
export function exchangeRates(
  { resources, tank }: Pick<SimulationState, 'resources' | 'tank'>,
  config: GasExchangeConfig
): Record<Gas, number> {
  if (resources.water <= 0) return { oxygen: 0, co2: 0 };
  const velocity = filmVelocity(resources.flow / tank.capacity, config);
  const surface = (velocity * calculateWaterSurface(tank.capacity)) / CM3_PER_LITER;
  const rate = (velocityRatio: number, perLitreOfAir: number): number =>
    (velocityRatio * surface + resources.airFlow * bubbleExchange(velocityRatio * config.bubbleTransfer, perLitreOfAir)) /
    resources.water;
  return {
    oxygen: rate(1, o2PerLitreOfAir(resources.temperature)),
    co2: rate(CO2_VELOCITY_RATIO, co2PerLitreOfAir(resources.temperature)),
  };
}

/** mg/L of each gas water this warm holds in balance with air carrying `roomCo2` ppm of CO₂. */
export function gasSaturation(temperature: number, roomCo2: number): Record<Gas, number> {
  return { oxygen: calculateO2Saturation(temperature), co2: calculateCo2Saturation(temperature, roomCo2) };
}

/** One gas's hour under the air, mg/L. */
export interface GasHour {
  /** Where the hour ends with nothing more touching the gas. */
  untouched: number;
  /** Share of what a steady source puts in over the hour that is still there at its end. */
  kept: number;
}

/** The level the hour ends at on a steady `source`, mg/L over the hour, net of what draws on it. */
export const hourEnd = ({ untouched, kept }: GasHour, source: number): number => untouched + kept * source;

/** The hour with a steady `source` of the gas already in it. */
export const withSource = (hour: GasHour, source: number): GasHour => ({ ...hour, untouched: hourEnd(hour, source) });

/** An hour under air that closes a gap to `saturation` at `rate`, per hour, on water starting at `level`. */
export const gasHour = (rate: number, level: number, saturation: number): GasHour => ({
  untouched: level * Math.exp(-rate) + saturation * hourlyDraw(rate),
  kept: meanOfExp(-rate),
});

/** The hour a tank's gases start on. */
export function gasHours(
  { resources, tank, environment }: Pick<SimulationState, 'resources' | 'tank' | 'environment'>,
  config: GasExchangeConfig
): Record<Gas, GasHour> {
  const rates = exchangeRates({ resources, tank }, config);
  const saturation = gasSaturation(resources.temperature, environment.roomCo2);
  const hour = (gas: Gas): GasHour => gasHour(rates[gas], resources[gas], saturation[gas]);
  return { oxygen: hour('oxygen'), co2: hour('co2') };
}

type GasEffect = Extract<Effect, { delta: number }> & { resource: Gas };

export const isGasEffect = (effect: Effect): effect is GasEffect =>
  effect.resource === 'oxygen' || effect.resource === 'co2';

/** mg/L these effects put in each gas, net. */
export const netSource = (effects: readonly Effect[]): Record<Gas, number> => {
  const moved = effects.filter(isGasEffect);
  const net = (gas: Gas): number => sum(moved.flatMap((effect) => (effect.resource === gas ? [effect.delta] : [])));
  return { oxygen: net('oxygen'), co2: net('co2') };
};

/** What crosses the surface over an hour whose other processes move `source` of each gas. */
export function surfaceExchange(
  state: Pick<SimulationState, 'resources' | 'tank' | 'environment'>,
  source: Record<Gas, number>,
  config: GasExchangeConfig
): Effect[] {
  const hours = gasHours(state, config);
  return GASES.flatMap((gas) => {
    const delta = hourEnd(hours[gas], source[gas]) - (state.resources[gas] + source[gas]);
    return delta === 0 ? [] : [{ tier: 'passive', resource: gas, delta, source: SOURCE[gas] }];
  });
}
