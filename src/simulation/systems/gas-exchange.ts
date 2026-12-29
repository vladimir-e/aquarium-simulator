/**
 * Gas exchange - dissolved O2 and CO2 relaxing toward the room's air across
 * the water surface and the bubbles rising through it. Closes the PASSIVE tier.
 *
 * Two-film transfer: each gas crosses at `kLa × (equilibrium − C)`, where
 * `kLa` is a transfer velocity times the area it works over per volume of
 * standing water. The surface's velocity comes off the turbulence the return
 * flow and the bubble plume dissipate there; the bubbles carry their own area
 * and saturate as they rise; the air above the water is the film in series.
 * The hour is integrated exactly, beside every other source and sink in it.
 */

import type { Effect, EffectTier } from '../core/effects.js';
import type { SimulationState } from '../state.js';
import type { TunableConfig } from '../config/index.js';
import { type GasExchangeConfig, gasExchangeDefaults } from '../config/gas-exchange.js';
import { MW_CO2, MW_O2 } from '../core/chemistry.js';
import { calculateFloorArea, calculateWaterDepth } from '../core/geometry.js';
import { hourlyDraw, hourlyExchange, KELVIN } from '../core/kinetics.js';
import { sum } from '../core/sum.js';
import { getLidMultiplier } from './evaporation.js';

export type Gas = 'oxygen' | 'co2';

export const GASES: readonly Gas[] = ['oxygen', 'co2'];

/** The tier gas exchange closes: it runs on what the tier's systems and the hour's earlier stages moved. */
export const GAS_EXCHANGE_TIER: EffectTier = 'passive';

/** A gas relaxing toward `equilibrium` mg/L at a first-order `rate` per hour. */
export interface Relaxation {
  rate: number;
  equilibrium: number;
}

// ============================================================================
// Physical constants
// ============================================================================

const SECONDS_PER_HOUR = 3600;
const CM_PER_M = 100;
const CM3_PER_L = 1000;
/** Gravity, m/s². */
const GRAVITY = 9.81;
/** Density of water, kg/m³. */
const WATER_DENSITY = 997;
/** Gas constant, L·atm/mol/K. */
const GAS_CONSTANT = 0.082057;
/** Mole fraction of O2 in dry air. */
const AIR_O2_FRACTION = 0.2095;
/** Henry solubility of CO2 in fresh water at 25 °C, mol/L/atm (Weiss 1974; Sander 2015). */
const CO2_HENRY = 0.034;
/** Its van 't Hoff temperature, K: `d ln(K_H) / d(1/T)` (Sander 2015). */
const CO2_HENRY_TEMPERATURE = 2400;
const HENRY_REFERENCE = 25;
/** The Schmidt number transfer velocities are quoted at: CO2 in fresh water at 20 °C. */
const SCHMIDT_REFERENCE = 600;
const SCHMIDT_TEMPERATURE = 20;
/** Schmidt numbers in fresh water at 20 °C (Wanninkhof 1992, J. Geophys. Res. 97). */
const SCHMIDT_20: Record<Gas, number> = { oxygen: 530, co2: 600 };
/**
 * The small-eddy model's coefficient (Lamont & Scott 1970, AIChE J. 16): a
 * surface renewed by turbulence dissipating `ε` W/kg transfers at
 * `0.4 × Sc^-½ × (ε ν)^¼`.
 */
const SMALL_EDDY_COEFFICIENT = 0.4;

const MOLAR_MASS: Record<Gas, number> = { oxygen: MW_O2, co2: MW_CO2 };

// ============================================================================
// Water and air
// ============================================================================

/** Dynamic viscosity of water, Pa·s (the Vogel fit: 1.00 mPa·s at 20 °C, 0.89 at 25). */
export function waterViscosity(temperature: number): number {
  return 2.414e-5 * Math.pow(10, 247.8 / (temperature + KELVIN - 140));
}

/**
 * Schmidt number of a gas in water, `ν / D`. Diffusivity follows
 * Stokes–Einstein, `D ∝ T / μ`, so every gas's falls with the square of the
 * viscosity, and two gases keep the ratio of their diffusivities at any
 * temperature.
 */
export function schmidtNumber(gas: Gas, temperature: number): number {
  const viscosity = waterViscosity(temperature) / waterViscosity(SCHMIDT_TEMPERATURE);
  return (SCHMIDT_20[gas] * viscosity * viscosity * (SCHMIDT_TEMPERATURE + KELVIN)) / (temperature + KELVIN);
}

/**
 * Calculate O2 saturation based on temperature.
 * Colder water holds more dissolved oxygen (Henry's Law).
 *
 * @param temperature - Water temperature in °C
 * @returns O2 saturation concentration in mg/L
 */
export function calculateO2Saturation(
  temperature: number,
  config: GasExchangeConfig = gasExchangeDefaults
): number {
  const saturation =
    config.o2SaturationBase + config.o2SaturationSlope * (temperature - config.o2ReferenceTemp);
  // Floor at 4 mg/L even at extreme temperatures
  return Math.max(saturation, 4.0);
}

/** mg/L of a gas in air it makes up `fraction` of, at one atmosphere. */
function airConcentration(gas: Gas, fraction: number, temperature: number): number {
  return (fraction * MOLAR_MASS[gas] * 1000) / (GAS_CONSTANT * (temperature + KELVIN));
}

/** Share of the room's air a gas makes up. */
function airFraction(gas: Gas, config: GasExchangeConfig): number {
  return gas === 'oxygen' ? AIR_O2_FRACTION : config.roomCo2 * 1e-6;
}

/**
 * mg/L of CO2 water holds against the room's air: Henry's law on the room's
 * partial pressure, colder water holding more. Outdoor air leaves ~0.6 mg/L
 * at 25 °C; a room at 800 ppm, twice that.
 */
export function calculateCo2Equilibrium(
  temperature: number,
  config: GasExchangeConfig = gasExchangeDefaults
): number {
  const kelvin = temperature + KELVIN;
  const henry = CO2_HENRY * Math.exp(CO2_HENRY_TEMPERATURE * (1 / kelvin - 1 / (HENRY_REFERENCE + KELVIN)));
  return henry * MW_CO2 * 1000 * airFraction('co2', config);
}

/** mg/L of a gas the water holds once it has come level with the room's air. */
export function gasEquilibrium(
  gas: Gas,
  temperature: number,
  config: GasExchangeConfig = gasExchangeDefaults
): number {
  return gas === 'oxygen' ? calculateO2Saturation(temperature, config) : calculateCo2Equilibrium(temperature, config);
}

/**
 * Solubility of a gas as a ratio of concentrations, water over air, at
 * equilibrium: ~0.03 for oxygen, ~0.8 for CO2. It is what makes the same
 * litre of air nearly bottomless to oxygen and quickly full of CO2.
 */
export function gasSolubility(
  gas: Gas,
  temperature: number,
  config: GasExchangeConfig = gasExchangeDefaults
): number {
  return gasEquilibrium(gas, temperature, config) / airConcentration(gas, airFraction(gas, config), temperature);
}

// ============================================================================
// Transfer
// ============================================================================

/** The water a tank exchanges gas through, as the hour meets it. */
export interface ExchangeSurface {
  /** Water surface, cm² */
  area: number;
  /** Standing water, L */
  water: number;
  /** Depth of that water, cm: what a bubble rises through */
  depth: number;
  /** Water moved, L/h */
  flow: number;
  /** Air bubbled through the water, L/h */
  air: number;
  /** Share of an open surface's air-side transfer the lid leaves, 0–1 */
  lid: number;
  /** °C */
  temperature: number;
}

/** The exchange surface of a tank: the box's floor over the water standing in it. */
export function exchangeSurface({ tank, resources, equipment }: SimulationState): ExchangeSurface {
  return {
    area: calculateFloorArea(tank.capacity),
    water: resources.water,
    depth: calculateWaterDepth(tank.capacity, resources.water),
    flow: resources.flow,
    air: resources.aeration,
    lid: getLidMultiplier(equipment.lid.type),
    temperature: resources.temperature,
  };
}

/**
 * W/kg of turbulence dissipated at the surface: the share that reaches it of
 * the kinetic energy the return flow carries in, `½ v²` a kilogram, and of
 * the work the rising air does on the water, `g × depth` a kilogram of water
 * displaced — each per kilogram of standing water.
 */
export function surfaceDissipation(
  { water, depth, flow, air }: ExchangeSurface,
  config: GasExchangeConfig = gasExchangeDefaults
): number {
  if (water <= 0) return 0;
  const jet = (0.5 * config.returnVelocity * config.returnVelocity * flow) / water;
  const plume = (GRAVITY * (depth / CM_PER_M) * air) / water;
  return (config.surfaceEnergyShare * (jet + plume)) / SECONDS_PER_HOUR;
}

/**
 * Transfer velocity of the surface at a Schmidt number of 600, cm/h: the
 * still surface's, and the small-eddy model's on the turbulence dissipated
 * there. Dissipation adds and velocity goes as its fourth root, so the two
 * add as fourth powers — it rises from the still value without a step and
 * doubles only on sixteen times the power.
 */
export function surfaceK600(
  dissipation: number,
  temperature: number,
  config: GasExchangeConfig = gasExchangeDefaults
): number {
  const viscosity = waterViscosity(temperature) / WATER_DENSITY;
  const stirred =
    (SMALL_EDDY_COEFFICIENT * CM_PER_M * SECONDS_PER_HOUR) ** 4 * ((dissipation * viscosity) / SCHMIDT_REFERENCE ** 2);
  return Math.pow(config.stillPistonVelocity ** 4 + stirred, 0.25);
}

/** Transfer velocity of a gas, cm/h, off the velocity quoted at 600: `k ∝ Sc^-½` across a renewed surface. */
export function pistonVelocity(k600: number, gas: Gas, temperature: number): number {
  return k600 * Math.sqrt(SCHMIDT_REFERENCE / schmidtNumber(gas, temperature));
}

/**
 * Transfer units a bubble runs through on its way up: the share of its gap to
 * the water it closes is `1 − e^−units`. Oxygen's at 20 °C is the diffuser's
 * standard transfer efficiency over the depth; any gas's scales with its
 * transfer velocity and its solubility, since a soluble gas fills, or empties,
 * the same bubble sooner.
 */
export function bubbleTransferUnits(
  gas: Gas,
  depth: number,
  temperature: number,
  config: GasExchangeConfig = gasExchangeDefaults
): number {
  const reach = (of: Gas, at: number): number => gasSolubility(of, at, config) / Math.sqrt(schmidtNumber(of, at));
  return (
    (config.bubbleTransferPerMetre * (depth / CM_PER_M) * reach(gas, temperature)) /
    reach('oxygen', SCHMIDT_TEMPERATURE)
  );
}

/**
 * What a tank's water exchanges a gas at, per hour: `kLa`.
 *
 * - The surface: the gas's transfer velocity over the surface, per volume of
 *   standing water.
 * - The bubbles: each litre of air could carry `1 / solubility` litres of
 *   water's worth of the gap, and closes the share its transfer units allow —
 *   so bubbles strip CO2 by the physics that dissolves oxygen, and saturate
 *   with it long before they would with oxygen.
 * - The air side: the headspace is swept by the lid's share of an open
 *   surface's air-side transfer and by the air bubbled in, in series with the
 *   water. Nearly free for oxygen; a film of its own for soluble CO2; and
 *   under a sealed lid with no air pumped in, the whole of it.
 *
 * The air side is the steady headspace: what the surface gives it and the
 * bubbles carry into it leaves with the sweep, so with `Q` the sweep and
 * `K_s`, `K_b` the surface's and the bubbles' conductances the tank trades
 * `(K_s + K_b) × Q / (Q + K_s × solubility)`. Only the surface is in the
 * denominator because only the surface exchanges with the headspace: the
 * bubbles are made of the room's air, and their own limit — the air pumped,
 * over the solubility — is already in `K_b`. Together they never trade more
 * than the sweep can carry, `Q / solubility`.
 */
export function exchangeRate(
  gas: Gas,
  surface: ExchangeSurface,
  config: GasExchangeConfig = gasExchangeDefaults
): number {
  const { area, water, depth, air, lid, temperature } = surface;
  if (water <= 0 || area <= 0) return 0;

  const solubility = gasSolubility(gas, temperature, config);
  const velocity = pistonVelocity(surfaceK600(surfaceDissipation(surface, config), temperature, config), gas, temperature);
  const acrossSurface = (velocity * area) / (water * CM3_PER_L);
  const intoBubbles =
    (air / (water * solubility)) * hourlyDraw(bubbleTransferUnits(gas, depth, temperature, config));

  const sweep = config.airSideVelocity * lid + (air * CM3_PER_L) / area;
  const waterSide = velocity * solubility;
  return sweep > 0 ? ((acrossSurface + intoBubbles) * sweep) / (sweep + waterSide) : 0;
}

/** The exchange a tank runs on a gas this hour. */
export function gasRelaxation(state: SimulationState, gas: Gas, config: GasExchangeConfig): Relaxation {
  return {
    rate: exchangeRate(gas, exchangeSurface(state), config),
    equilibrium: gasEquilibrium(gas, state.resources.temperature, config),
  };
}

// ============================================================================
// The hour
// ============================================================================

/** mg/L of each gas in a tank's water. */
export type GasLevels = Pick<SimulationState['resources'], Gas>;

const SOURCE: Record<Gas, string> = { oxygen: 'gas-exchange-o2', co2: 'gas-exchange-co2' };

/**
 * Close the tier on the air: what each gas trades with it over the hour,
 * integrated exactly beside what the hour's earlier stages moved — the
 * difference between the water as it stands and as the hour `began` — and
 * what the tier's own systems move, read off their `effects`. All of it runs
 * at a steady pace through the hour the exchange relaxes over, so a tank
 * settles where exchange balances its sources, at any rate.
 */
export function exchangeGases(
  state: SimulationState,
  config: TunableConfig,
  began: GasLevels,
  effects: readonly Effect[]
): Effect[] {
  return GASES.flatMap((gas): Effect[] => {
    const { rate, equilibrium } = gasRelaxation(state, gas, config.gasExchange);
    const level = state.resources[gas];
    const concurrent = sum(effects.map((effect) => (effect.resource === gas ? effect.delta : 0)));
    const delta = hourlyExchange(level, equilibrium, rate, level - began[gas], concurrent);
    return delta === 0 ? [] : [{ tier: GAS_EXCHANGE_TIER, resource: gas, delta, source: SOURCE[gas] }];
  });
}
