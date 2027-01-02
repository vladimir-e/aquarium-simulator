/**
 * Gas exchange — O2 and CO2 crossing between the water and the air, by
 * two-film theory: at `k · A · (saturation − level)`, in either direction.
 *
 * Everything else the hour does to a gas lands on it as one steady net source,
 * and the exchange answers that in closed form, so a level closes on
 * `saturation + source / K` at any rate and never passes it.
 *
 * CO₂ is a small part of the carbon the water holds: as its level moves, the
 * bicarbonate gives it up or takes it back at the alkalinity the water has. So
 * the CO₂ level closes on the same plateau, slowed by all that has to move
 * with it, and it is the whole of the carbon that adds up.
 */

import { moved, type Effect } from '../core/effects.js';
import { isAmount } from '../resources/held.js';
import type { Conditions } from '../conditions.js';
import type { Resources, SimulationState } from '../state.js';
import { CM3_PER_LITER, filmVelocity, type Film } from '../core/film.js';
import { calculateCo2Saturation, calculateO2Saturation, co2Enhancement, co2PerLitreOfAir, o2PerLitreOfAir } from '../core/gases.js';
import { calculateWaterSurface } from '../core/geometry.js';
import { hourlyDraw, meanOfExp, risingRoot } from '../core/kinetics.js';
import { boundCarbon, getPh } from '../core/carbonate.js';
import { getDkh } from '../resources/helpers.js';
import { sum } from '../core/sum.js';

/** The film under the open surface. */
export const SURFACE_FILM: Film = {
  // Film theory, k = D/δ. Downing & Truesdale (1956, Zoologica 41:129) reckon an
  // aquarium nothing stirs at 1 cm/h, over the 0.2–0.5 of stagnant water for the
  // fish and the draughts, and measure 1–10 in water stirred slowly, its surface
  // slightly disturbed; at regular vortices, 10–50, no outlet leaves it.
  stillFilm: 0.072,
  briskFilm: 0.0072,
  // Set by hand: the turnover that stands for the top of that. What
  // overfeeding does turns on it: at 8 an overfed community lasts 31 days before
  // its first fish suffocates, at 10 it lasts 22 and at 15 it lasts 14; and the
  // full tank on its usual food falls to 4.2, 3.9 and 3.4 mg/L of oxygen, where
  // the first of its fish is harmed under 3.2.
  briskTurnover: 10,
};

/** Litres of water a litre of pumped air brings to equilibrium, before the bubble fills. */
// A litre of air carries the oxygen 31 L of water holds in balance with it,
// and a stone gives up some 2 % of it on the way up a tank and in breaking at
// the top. Set by hand between the 0.3 of coarse bubbles in aeration works and
// the 1.6 Downing & Truesdale reckon for a tank's stone at bubbles 2 mm across.
export const BUBBLE_TRANSFER = 0.6;

export const GASES = ['oxygen', 'co2'] as const;

export type Gas = (typeof GASES)[number];

/** CO₂'s transfer velocity over oxygen's: surface renewal goes by the root of diffusivity, 1.92 against 2.10×10⁻⁵ cm²/s at 25 °C. */
export const CO2_VELOCITY_RATIO = Math.sqrt(1.92 / 2.1);

/**
 * Litres of water a litre of air brings to balance on its way up, `transfer`
 * the litres it would if it never filled: a bubble closes on the most it can
 * hold, `perLitreOfAir`, which CO₂ all but reaches and oxygen barely starts on.
 */
function bubbleExchange(transfer: number, perLitreOfAir: number): number {
  return perLitreOfAir * hourlyDraw(transfer / perLitreOfAir);
}

/**
 * Share of its gap to saturation each gas closes per hour, first-order: across
 * the surface, where CO₂ reacts on its way over, and through an air pump's
 * bubbles, gone before it can.
 */
export function exchangeRates(
  { resources, tank }: Pick<SimulationState, 'resources' | 'tank'>,
  { flow, airFlow }: Pick<Conditions, 'flow' | 'airFlow'>
): Record<Gas, number> {
  if (resources.water <= 0) return { oxygen: 0, co2: 0 };
  const velocity = filmVelocity(flow / tank.capacity, SURFACE_FILM);
  const surface = (velocity * calculateWaterSurface(tank.capacity)) / CM3_PER_LITER;
  const rate = (velocityRatio: number, perLitreOfAir: number, enhancement = 1): number =>
    (enhancement * velocityRatio * surface + airFlow * bubbleExchange(velocityRatio * BUBBLE_TRANSFER, perLitreOfAir)) /
    resources.water;
  return {
    oxygen: rate(1, o2PerLitreOfAir(resources.temperature)),
    co2: rate(
      CO2_VELOCITY_RATIO,
      co2PerLitreOfAir(resources.temperature),
      co2Enhancement(getPh(resources), CO2_VELOCITY_RATIO * velocity)
    ),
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

/** An hour under air that closes a gap to `saturation` at `rate`, per hour, on water starting at `level`. */
export const gasHour = (rate: number, level: number, saturation: number): GasHour => ({
  untouched: level * Math.exp(-rate) + saturation * hourlyDraw(rate),
  kept: meanOfExp(-rate),
});

/** CO₂'s hour under the air, in water of an alkalinity: `source` is what it already has coming, mg/L over the hour. */
export interface CarbonHour {
  rate: number;
  level: number;
  saturation: number;
  dkh: number;
  source: number;
}

/**
 * The steady source, mg/L of carbon over the hour, that ends it at `end`: what
 * the air took at the start's gap, and what the water gained, less what the
 * air took of that — on the share of the gain that shows as CO₂, mean over the
 * hour. It rises with `end`.
 */
function sourceTo({ rate, level, saturation, dkh }: CarbonHour, end: number): number {
  const risen = end - level;
  const gained = risen + boundCarbon(end, dkh) - boundCarbon(level, dkh);
  const free = gained === 0 ? 0 : risen / gained;
  return rate * (level - saturation) + gained / meanOfExp(-rate * free);
}

/** The CO₂ the hour ends at, mg/L, with `draw` taking its mg/L of carbon at that level. */
export function carbonLeft(hour: CarbonHour, draw: (level: number) => number = () => 0): number {
  const most = hour.level + hour.saturation + Math.max(0, hour.source);
  return risingRoot((level) => sourceTo(hour, level) + draw(level) - hour.source, 0, most);
}

/** Each gas's hour under the air, on the water it opens on. */
export interface GasHours {
  oxygen: GasHour;
  co2: Omit<CarbonHour, 'source'>;
}

/** The hour a tank's gases start on. */
export function gasHours(
  { resources, tank }: Pick<SimulationState, 'resources' | 'tank'>,
  { saturation, ...moving }: Pick<Conditions, 'flow' | 'airFlow' | 'saturation'>
): GasHours {
  const rates = exchangeRates({ resources, tank }, moving);
  return {
    oxygen: gasHour(rates.oxygen, resources.oxygen, saturation.oxygen),
    co2: {
      rate: rates.co2,
      level: resources.co2,
      saturation: saturation.co2,
      dkh: getDkh(resources.kh, resources.water),
    },
  };
}

type GasEffect = Extract<Effect, { delta: number }> & { resource: Gas };

/** Whether the air is to answer it: it moves a gas, by a finite amount. */
export const awaitsAir = (effect: Effect): effect is GasEffect =>
  (effect.resource === 'oxygen' || effect.resource === 'co2') && isAmount(effect.delta);

/** mg/L these effects put in each gas, net. */
export const netSource = (effects: readonly Effect[]): Record<Gas, number> => {
  const crossing = effects.filter(awaitsAir);
  const net = (gas: Gas): number => sum(crossing.flatMap((effect) => (effect.resource === gas ? [effect.delta] : [])));
  return { oxygen: net('oxygen'), co2: net('co2') };
};

/**
 * What crosses the surface over the hour the gases opened on, `hours`, whose
 * other processes move `source` of each, and the CO₂ the water's own
 * bicarbonate gives up or takes back over it. Whatever has moved the KH since
 * those gases were read, once the equipment had landed, moved protons and no carbon, so
 * acid turns bicarbonate into CO₂.
 */
export function surfaceExchange(
  { water, oxygen, co2, kh }: Pick<Resources, 'water' | 'oxygen' | 'co2' | 'kh'>,
  hours: GasHours,
  source: Record<Gas, number>
): Effect[] {
  if (water <= 0) return [];
  const dkh = getDkh(kh, water);
  const opening = boundCarbon(co2, hours.co2.dkh);
  const freed = opening - boundCarbon(co2, dkh);
  const end = carbonLeft({ ...hours.co2, dkh, source: source.co2 + freed });
  const released = opening - boundCarbon(end, dkh);
  return [
    ...moved('oxygen', hourEnd(hours.oxygen, source.oxygen) - (oxygen + source.oxygen), { cause: 'gas-exchange-o2' }),
    ...moved('co2', end - (co2 + source.co2 + released), { cause: 'gas-exchange-co2' }),
    ...moved('co2', released, { cause: 'bicarbonate' }),
  ];
}
