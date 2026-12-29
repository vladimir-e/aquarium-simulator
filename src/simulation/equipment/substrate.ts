/**
 * Substrate equipment for bacteria colonization and plant rooting, and the
 * store of nutrients a root feeder draws on.
 */

import { produce } from 'immer';
import type { Effect } from '../core/effects.js';
import type { Resources, SimulationState } from '../state.js';
import { type WaterChemistryConfig, waterChemistryDefaults } from '../config/water-chemistry.js';
import {
  mapNutrients,
  NUTRIENTS,
  nutrientsDefaults,
  ZERO_NUTRIENTS,
  type NutrientsConfig,
  type NutrientVector,
} from '../config/nutrients.js';
import { MG_PER_G, N_TO_NO3_MASS_RATIO } from '../core/chemistry.js';
import { getKhMass } from '../resources/helpers.js';
import { NO_ORGANICS, portion, type Organics } from '../core/organics.js';

export type SubstrateType = 'none' | 'sand' | 'gravel' | 'aqua_soil';

export interface Substrate {
  /** Substrate type affects surface area and plant rooting */
  type: SubstrateType;
  /** The bed's mulm — filled by settling food and waste, drained by its rot */
  organicReserve: Organics;
  /** Hardness the bed can still take up, mg of CaCO3 — spent as it loads, regained as it gives some back */
  khReserve: number;
  /** mg of each nutrient the bed holds — filled by root tabs, drained by roots and the leak */
  nutrients: NutrientVector;
}

export const DEFAULT_SUBSTRATE: Substrate = {
  type: 'none',
  organicReserve: NO_ORGANICS,
  khReserve: 0,
  nutrients: ZERO_NUTRIENTS,
};

/** Substrate bacteria surface per liter of tank (cm²/L) */
export const SUBSTRATE_SURFACE_PER_LITER: Record<SubstrateType, number> = {
  none: 0,
  sand: 400,
  gravel: 800,
  aqua_soil: 1200,
};

/**
 * Organic matter a fresh bed holds per liter of tank (g/L).
 *
 * Distinct from `SUBSTRATE_SURFACE_PER_LITER`: surface is the colony
 * ceiling, this is the ammonia source.
 */
export const SUBSTRATE_ORGANIC_PER_LITER: Record<SubstrateType, number> = {
  none: 0,
  sand: 0.011,
  gravel: 0.013,
  aqua_soil: 0.05,
};

/**
 * What a gram of a fresh bag's organic matter is made of, whatever the keeper
 * feeds: a lean food's 5 % N at Redfield's N:P, the bed's rot calibrated on it.
 */
export const SUBSTRATE_ORGANIC_COMPOSITION: Organics = {
  grams: 1,
  carbon: 0.45,
  nutrients: { nitrate: 0.05 * N_TO_NO3_MASS_RATIO * MG_PER_G, phosphate: 20, potassium: 8, iron: 0.2 },
};

/**
 * Hardness a fresh bed can take up per liter of tank (mg CaCO3/L). Only
 * aqua soil buffers; inert beds leave KH alone.
 */
export const SUBSTRATE_KH_RESERVE_PER_LITER: Record<SubstrateType, number> = {
  none: 0,
  sand: 0,
  gravel: 0,
  aqua_soil: 700,
};

/**
 * Nutrients a fresh bed holds per liter of tank (mg/L). Aqua soil comes
 * charged — enough to carry a sword for months untabbed; inert beds hold none.
 */
export const SUBSTRATE_NUTRIENTS_PER_LITER: Record<SubstrateType, NutrientVector> = {
  none: ZERO_NUTRIENTS,
  sand: ZERO_NUTRIENTS,
  gravel: ZERO_NUTRIENTS,
  aqua_soil: { nitrate: 50, phosphate: 5, potassium: 20, iron: 1 },
};

/**
 * Gets the bacteria surface area for a substrate type (cm²).
 * Surface scales with tank capacity.
 */
export function getSubstrateSurface(type: SubstrateType, tankCapacity: number): number {
  return SUBSTRATE_SURFACE_PER_LITER[type] * tankCapacity;
}

/**
 * Gets the organic reserve a fresh bed of this type starts with.
 * Scales with tank capacity, so concentration is volume-independent.
 */
export function getSubstrateOrganicReserve(type: SubstrateType, tankCapacity: number): Organics {
  return portion(SUBSTRATE_ORGANIC_COMPOSITION, SUBSTRATE_ORGANIC_PER_LITER[type] * tankCapacity);
}

/** Gets the hardness a fresh bed of this type can take up (mg CaCO3). */
export function getSubstrateKhReserve(type: SubstrateType, tankCapacity: number): number {
  return SUBSTRATE_KH_RESERVE_PER_LITER[type] * tankCapacity;
}

/** mg of each nutrient a fresh bed of this type holds. */
export function getSubstrateNutrients(type: SubstrateType, tankCapacity: number): NutrientVector {
  const perLiter = SUBSTRATE_NUTRIENTS_PER_LITER[type];
  return mapNutrients((n) => perLiter[n] * tankCapacity);
}

/** A bed of this type straight out of the bag. */
export function freshSubstrate(type: SubstrateType, tankCapacity: number): Substrate {
  return {
    type,
    organicReserve: getSubstrateOrganicReserve(type, tankCapacity),
    khReserve: getSubstrateKhReserve(type, tankCapacity),
    nutrients: getSubstrateNutrients(type, tankCapacity),
  };
}

/**
 * Swaps the bed for one of a different type, which is the only way a tank
 * gets its reserves back: the new bag of soil is new material.
 *
 * The bed alone — everything a swap costs the rest of the tank is `rescape`.
 * Returns the *same object* when the type is unchanged, which is how that
 * caller tells a rescape from a no-op.
 */
export function replaceSubstrate(
  substrate: Substrate,
  type: SubstrateType,
  tankCapacity: number
): Substrate {
  if (type === substrate.type) return substrate;
  return freshSubstrate(type, tankCapacity);
}

/** mg of each nutrient the bed leaks into the water this tick — a share of what it holds. */
export function calculateBedLeak(
  nutrients: NutrientVector,
  config: NutrientsConfig = nutrientsDefaults
): NutrientVector {
  return mapNutrients((n) => nutrients[n] * config.bedLeakRate);
}

/**
 * mg of CaCO3 of hardness the bed takes out of the water this tick, below zero
 * when it gives some back.
 *
 * Soil is a weak-acid cation exchanger: it swaps H⁺ for the Ca²⁺ and Mg²⁺ that
 * stand with bicarbonate, so what it trades in is whichever of KH and GH runs
 * short. Free sites take it up by what the water holds, filled ones give it
 * back, and the two meet at an equilibrium that rises from nothing over a
 * fresh bed, through `aquaSoilHalfLoadHardness` at half load, to past the tap.
 */
export function calculateSoilExchange(
  { kh, gh, water }: Pick<Resources, 'kh' | 'gh' | 'water'>,
  substrate: Substrate,
  tankCapacity: number,
  config: WaterChemistryConfig = waterChemistryDefaults
): number {
  const sites = getSubstrateKhReserve(substrate.type, tankCapacity);
  if (sites <= 0) return 0;
  const free = substrate.khReserve / sites;
  const exchangeable = Math.max(0, Math.min(kh, gh));
  const halfLoad = getKhMass(config.aquaSoilHalfLoadHardness, water);
  return config.aquaSoilExchangeRate * (exchangeable * free - halfLoad * (1 - free));
}

export interface SubstrateUpdateResult {
  state: SimulationState;
  effects: Effect[];
}

/**
 * The bed buffers by cation exchange: every mg of Ca²⁺ and Mg²⁺ it holds on to
 * gives up the H⁺ that spends as much carbonate, so KH and GH move together,
 * and back again. Its nutrient store leaks into the water.
 */
export function substrateUpdate(
  state: SimulationState,
  chemistry: WaterChemistryConfig = waterChemistryDefaults,
  nutrients: NutrientsConfig = nutrientsDefaults
): SubstrateUpdateResult {
  const { substrate } = state.equipment;
  const leaked = calculateBedLeak(substrate.nutrients, nutrients);
  const uptake =
    state.resources.water > 0
      ? calculateSoilExchange(state.resources, substrate, state.tank.capacity, chemistry)
      : 0;

  const leaking = NUTRIENTS.filter((n) => leaked[n] > 0);
  if (uptake === 0 && leaking.length === 0) {
    return { state, effects: [] };
  }

  const effects: Effect[] = leaking.map((n) => ({
    tier: 'immediate',
    resource: n,
    delta: leaked[n],
    source: 'substrate-leak',
  }));
  if (uptake !== 0) {
    effects.push(
      { tier: 'immediate', resource: 'kh', delta: -uptake, source: 'substrate-buffer' },
      { tier: 'immediate', resource: 'gh', delta: -uptake, source: 'substrate-buffer' }
    );
  }

  return {
    state: produce(state, (draft) => {
      draft.equipment.substrate.khReserve -= uptake;
      for (const n of leaking) draft.equipment.substrate.nutrients[n] -= leaked[n];
    }),
    effects,
  };
}
