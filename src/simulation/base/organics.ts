/**
 * Organic matter as a pool holds it — food, a gut, the standing waste, the
 * bed's mulm: grams of dry mass, the grams of carbon in them, and the mg of
 * each nutrient, nitrogen counted as the nitrate it ends up as. Whatever enters
 * brings its own composition, and whatever leaves takes its share of the
 * content with it.
 */

import { mapNutrients, NUTRIENTS, ZERO_NUTRIENTS, type MineralVector, type NutrientVector } from './nutrients.js';
import { N_TO_NO3_MASS_RATIO } from './chemistry.js';
import { sum } from './sum.js';

/** Grams of nitrogen in a gram of food. */
// A flake labelled 45–48 % crude protein as fed is about half protein dry,
// and protein is 16 % N.
export const FOOD_NITROGEN_FRACTION = 0.08;

/** Grams of carbon in a gram of food. */
// A flake on a dry basis: about half protein, a tenth fat, a quarter
// carbohydrate and a tenth ash comes to 0.45–0.47 g C/g.
export const FOOD_CARBON_FRACTION = 0.45;

/** mg of each mineral in a gram of food. */
// A flake carries 1.2 % P (37 mg PO₄/g), N:P ≈ 7 by mass against its 8 %
// N, about 1 % K and a few hundred ppm Fe.
export const FOOD_MINERAL_CONTENT: MineralVector = {
  phosphate: 37,
  potassium: 8,
  iron: 0.2,
};

/** mg of NO₃ a gram of food's nitrogen makes once it is nitrate. */
export const NITRATE_PER_GRAM_OF_FOOD = FOOD_NITROGEN_FRACTION * N_TO_NO3_MASS_RATIO * 1000;

export interface Organics {
  grams: number;
  carbon: number;
  nutrients: NutrientVector;
}

export const NO_ORGANICS: Readonly<Organics> = Object.freeze({ grams: 0, carbon: 0, nutrients: ZERO_NUTRIENTS });

/** A gram of food. */
export const FOOD_RECIPE: Readonly<Organics> = Object.freeze({
  grams: 1,
  carbon: FOOD_CARBON_FRACTION,
  nutrients: { nitrate: NITRATE_PER_GRAM_OF_FOOD, ...FOOD_MINERAL_CONTENT },
});

export function atRecipe(grams: number): Organics {
  return portion(FOOD_RECIPE, grams);
}

export function scaleOrganics(pool: Organics, factor: number): Organics {
  return {
    grams: pool.grams * factor,
    carbon: pool.carbon * factor,
    nutrients: mapNutrients((n) => pool.nutrients[n] * factor),
  };
}

export function portion(pool: Organics, grams: number): Organics {
  return scaleOrganics(pool, pool.grams > 0 ? grams / pool.grams : 0);
}

/** One worked out of several, the weight and each element on its own. */
export function eachElement(work: (...amounts: number[]) => number, ...of: readonly Organics[]): Organics {
  return {
    grams: work(...of.map(({ grams }) => grams)),
    carbon: work(...of.map(({ carbon }) => carbon)),
    nutrients: mapNutrients((n) => work(...of.map(({ nutrients }) => nutrients[n]))),
  };
}

/** Flows netted exactly, a negative one's every element with it. */
export const sumOrganics = (...flows: readonly Organics[]): Organics => eachElement((...amounts) => sum(amounts), ...flows);

export const ELEMENTS = ['carbon', ...NUTRIENTS] as const;

export type OrganicElement = (typeof ELEMENTS)[number];

export function elements(pool: Organics): Record<OrganicElement, number> {
  return { carbon: pool.carbon, ...pool.nutrients };
}

/** Whether a flow carries nothing: one of no weight may still trade one make-up for another. */
export const isNoFlow = (flow: Organics): boolean => flow.grams === 0 && Object.values(elements(flow)).every((amount) => amount === 0);

function sufficiency(pool: Organics, of: Organics): Record<OrganicElement, number> {
  const held = elements(pool);
  const needed = elements(of);
  return Object.fromEntries(
    ELEMENTS.map((e) => [e, needed[e] > 0 ? held[e] / needed[e] : Infinity])
  ) as Record<OrganicElement, number>;
}

/** Grams of `of`'s composition the carbon and nutrients `pool` holds can build, its scarcest element ruling. */
export function buildable(pool: Organics, of: Organics): number {
  return of.grams * Math.min(...Object.values(sufficiency(pool, of)));
}

/** Pools summed into one: no element held below zero, and nothing held at no grams. */
export function addOrganics(...pools: readonly Organics[]): Organics {
  const total = sumOrganics(...pools);
  if (total.grams <= 0) return NO_ORGANICS;
  return {
    grams: total.grams,
    carbon: Math.max(0, total.carbon),
    nutrients: mapNutrients((n) => Math.max(0, total.nutrients[n])),
  };
}
