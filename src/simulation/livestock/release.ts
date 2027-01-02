/** What an animal's hour does to the water, as effects. */

import type { LoneCause, PartOf } from '../tank/causes.js';
import { moved, type Effect } from '../tank/effects.js';
import { WASTE_NUTRIENTS } from '../base/nutrients.js';
import type { Organics } from '../base/organics.js';
import { getPpm } from '../tank/resources/index.js';
import { FISH_COMPOSITION } from './fish-body.js';
import { burn, excrete, type Release } from './metabolism.js';
import { mintAmmonia } from '../microbes/ammonia.js';

/** Whose gills. */
type Animal = PartOf<'gill-excretion'>;

/** What a burn or an excretion does to the water: gill NH3 and minerals in, O2 out, CO2 in. */
function releaseEffects(released: Release, water: number, cause: LoneCause, animal: Animal): Effect[] {
  const gills = { cause: 'gill-excretion', part: animal } as const;
  return [
    ...mintAmmonia(released.ammonia, gills),
    ...WASTE_NUTRIENTS.flatMap((nutrient) => moved(nutrient, released.minerals[nutrient], gills)),
    ...moved('oxygen', -getPpm(released.oxygen, water), { cause }),
    ...moved('co2', getPpm(released.co2, water), { cause }),
  ];
}

export const burnEffects = (grams: number, water: number, cause: LoneCause, animal: Animal): Effect[] =>
  releaseEffects(burn(grams, FISH_COMPOSITION), water, cause, animal);

export const excretionEffects = (excess: Organics, water: number, cause: LoneCause, animal: Animal): Effect[] =>
  releaseEffects(excrete(excess), water, cause, animal);
