/**
 * Substrate equipment for bacteria colonization and plant rooting, and the
 * store of nutrients a root feeder draws on.
 */

import type { LoneCause } from '../core/causes.js';
import type { Effect } from '../core/effects.js';
import type { Resources, SimulationState } from '../state.js';
import { mapNutrients, ZERO_NUTRIENTS, type Nutrient, type NutrientVector } from '../core/nutrients.js';
import { MG_PER_G, N_TO_NO3_MASS_RATIO } from '../core/chemistry.js';
import { hourlyDraw, monodFactor } from '../core/kinetics.js';
import { getKhMass, getMassFromPpm } from '../resources/helpers.js';
import { BED_NUTRIENT_KEYS, BED_NUTRIENTS, type BedKey } from '../resources/types.js';
import { NO_ORGANICS, portion, type Organics } from '../core/organics.js';

/** Fraction of what the water holds that a bed with every site free takes up per hour: hardness on aqua soil, phosphate on any. */
// The water's own way through a bed sets the pace, whatever it trades.
export const BED_EXCHANGE_RATE = 0.01;

/** Hardness the water settles at over an aqua soil bed with half its sites filled, in degrees. */
export const AQUA_SOIL_HALF_LOAD_HARDNESS = 3;

/** Phosphate the water settles at over a bed with half its sites filled, ppm. */
// Sands and soils half fill at some tenths of a mg/L of phosphorus. Set by hand.
export const PHOSPHATE_HALF_LOAD = 1;

/** mg of phosphate a mg of iron, rusted out in the bed, has sites for. */
// One phosphate to five irons, set by hand: a fresh floc takes up to one to two,
// and an ageing one ever less.
export const PHOSPHATE_PER_IRON = 0.34;

/** Fraction of the dissolved iron that rusts and drops out per hour in oxygenated water. */
// Bare iron rusts within the hour at a tank's pH, and a chelate holds it for days.
// Set by hand between them: half gone in two days, whatever the pH.
export const IRON_OXIDATION_RATE = Math.LN2 / 48;

/** Fraction of the bed's iron that dissolves back per hour under water with no oxygen. */
// Half a bed's iron in a week without oxygen, set by hand.
export const IRON_REDUCTION_RATE = 0.004;

/** Dissolved O2 (mg/L) at which iron rusts at half its rate, and dissolves at half. */
export const IRON_OXYGEN_HALF_SATURATION = 0.2;

/** Share of each nutrient the bed holds that leaks into the water per hour, but for its phosphate and its iron. */
// A half-life of about five months: soil and tabs give their store up
// slowly, and a keeper re-tabs every month or two.
export const BED_LEAK_RATE = 0.0002;

export type SubstrateType = 'none' | 'sand' | 'gravel' | 'aqua_soil';

export interface Substrate {
  /** Substrate type affects surface area and plant rooting */
  type: SubstrateType;
  /** The bed's mulm — filled by settling food and waste, drained by its rot */
  organicReserve: Organics;
  /** Hardness the bed can still take up, mg of CaCO3 — spent as it loads, regained as it gives some back */
  khReserve: number;
  /** mg of each nutrient the bed holds — filled by root tabs, drained by roots and the leak, but for its phosphate, which the bed's sites trade with the water, and its iron, which rusts out of the water and dissolves back without oxygen */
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
 * ceiling, this is the ammonia source. Soil's is set by hand. Washed gravel
 * and sand carry none: no figure could be found for any that rots.
 */
export const SUBSTRATE_ORGANIC_PER_LITER: Record<SubstrateType, number> = {
  none: 0,
  sand: 0,
  gravel: 0,
  aqua_soil: 0.05,
};

/**
 * What a gram of a fresh bag of soil's organic matter is made of, whatever the keeper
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
 * Phosphate a bed's own grains have sites for per liter of tank (mg/L), before
 * the iron that rusts out on them adds its own. Set by hand, on some 0.15 kg of
 * bed a litre: clean quartz binds next to nothing, 20 mg of phosphorus a kg as
 * sand and half that as gravel, and a baked clay soil some 500.
 */
export const SUBSTRATE_PHOSPHATE_SITES_PER_LITER: Record<SubstrateType, number> = {
  none: 0,
  sand: 10,
  gravel: 5,
  aqua_soil: 200,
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

/** mg of each nutrient the bed leaks into the water this tick — a share of what it holds, but for its phosphate and its iron, which its sites and the oxygen hold on to. */
export function calculateBedLeak(nutrients: NutrientVector): NutrientVector {
  return mapNutrients((n) => (n === 'phosphate' || n === 'iron' ? 0 : nutrients[n] * BED_LEAK_RATE));
}

interface Exchanging {
  /** mg dissolved in the water. */
  dissolved: number;
  /** mg the bed holds. */
  held: number;
  /** mg it has sites for. */
  sites: number;
  /** mg the water holds in balance with a bed half full. */
  halfLoad: number;
}

/**
 * mg a bed takes out of the water in an hour, below zero when it gives some
 * back. Free sites take a solute up by what the water holds of it, filled ones
 * give it back, and the two meet at Langmuir's equilibrium: nothing over an
 * empty bed, `halfLoad` at half load, and past any tap towards full. Read at the
 * load the hour ends on, so neither the bed nor the water is ever overdrawn.
 */
export function bedExchange({ dissolved, held, sites, halfLoad }: Exchanging, rate: number): number {
  const total = dissolved + held;
  const b = sites + rate * (total + sites + halfLoad);
  if (b <= 0) return 0;
  const c = sites * (held + rate * total);
  return (2 * c) / (b + Math.sqrt(Math.max(0, b * b - 4 * rate * c))) - held;
}

/**
 * mg of CaCO3 of hardness the bed takes out of the water this tick, below zero
 * when it gives some back.
 *
 * Soil is a weak-acid cation exchanger: it swaps H⁺ for the Ca²⁺ and Mg²⁺ that
 * stand with bicarbonate, so what it trades in is whichever of KH and GH runs
 * short.
 */
export function calculateSoilExchange(
  { kh, gh, water }: Pick<Resources, 'kh' | 'gh' | 'water'>,
  substrate: Substrate,
  tankCapacity: number
): number {
  const sites = getSubstrateKhReserve(substrate.type, tankCapacity);
  if (sites <= 0) return 0;
  return bedExchange(
    {
      dissolved: Math.max(0, Math.min(kh, gh)),
      held: sites - substrate.khReserve,
      sites,
      halfLoad: getKhMass(AQUA_SOIL_HALF_LOAD_HARDNESS, water),
    },
    BED_EXCHANGE_RATE
  );
}

/** mg of phosphate a bed has sites for: its grains', and the iron's that has rusted out among them. */
export function phosphateSites(
  { type, nutrients }: Pick<Substrate, 'type' | 'nutrients'>,
  tankCapacity: number
): number {
  return SUBSTRATE_PHOSPHATE_SITES_PER_LITER[type] * tankCapacity + PHOSPHATE_PER_IRON * nutrients.iron;
}

/** mg of phosphate the bed takes out of the water this tick, below zero when it gives some back. */
export function calculatePhosphateExchange(
  { phosphate, water }: Pick<Resources, 'phosphate' | 'water'>,
  substrate: Pick<Substrate, 'type' | 'nutrients'>,
  tankCapacity: number
): number {
  return bedExchange(
    {
      dissolved: phosphate,
      held: substrate.nutrients.phosphate,
      sites: phosphateSites(substrate, tankCapacity),
      halfLoad: getMassFromPpm(PHOSPHATE_HALF_LOAD, water),
    },
    BED_EXCHANGE_RATE
  );
}

/**
 * mg of iron that rusts out of the water into the bed this tick, below zero when
 * more dissolves back. Oxygen drives the one and its want the other, so water run
 * down to none gives back the bed's iron, and the phosphate that sat on it with it.
 */
export function calculateIronRusted(
  { iron, oxygen }: Pick<Resources, 'iron' | 'oxygen'>,
  held: number
): number {
  const oxic = monodFactor(oxygen, IRON_OXYGEN_HALF_SATURATION);
  return iron * hourlyDraw(IRON_OXIDATION_RATE * oxic) - held * hourlyDraw(IRON_REDUCTION_RATE * (1 - oxic));
}

/**
 * What the bed trades with the water this tick, out of one and into the other.
 *
 * It buffers by cation exchange: every mg of Ca²⁺ and Mg²⁺ it holds on to gives
 * up the H⁺ that spends as much carbonate, so KH, GH and the reserve they are
 * spent from move together, and back again. Phosphate trades with its sites by
 * the same law, iron rusts out onto it, and the rest of its nutrient store leaks
 * into the water. Each is no more than the side it leaves holds.
 */
export function substrateUpdate({ resources, equipment: { substrate }, tank }: SimulationState): Effect[] {
  const wet = resources.water > 0;
  const uptake = wet ? calculateSoilExchange(resources, substrate, tank.capacity) : 0;
  const bound: Partial<NutrientVector> = wet
    ? {
        phosphate: calculatePhosphateExchange(resources, substrate, tank.capacity),
        iron: calculateIronRusted(resources, substrate.nutrients.iron),
      }
    : {};
  const leaked = calculateBedLeak(substrate.nutrients);

  const moved = (resource: 'kh' | 'gh' | Nutrient | BedKey, delta: number, cause: LoneCause): Effect[] =>
    delta !== 0 ? [{ tier: 'immediate', resource, delta, cause }] : [];
  return [
    ...BED_NUTRIENT_KEYS.flatMap((stock) => {
      const n = BED_NUTRIENTS[stock];
      const taken = bound[n] ?? 0;
      return [
        ...moved(n, leaked[n], 'substrate-leak'),
        ...moved(stock, -leaked[n], 'substrate-leak'),
        ...moved(n, -taken, 'substrate-binding'),
        ...moved(stock, taken, 'substrate-binding'),
      ];
    }),
    ...(['kh', 'gh', 'khReserve'] as const).flatMap((stock) => moved(stock, -uptake, 'substrate-buffer')),
  ];
}
