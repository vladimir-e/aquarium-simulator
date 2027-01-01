/** What an animal's hour does to the water, as effects. */

import type { Caused, LoneCause, PartOf } from '../core/causes.js';
import type { Effect } from '../core/effects.js';
import { WASTE_NUTRIENTS } from '../core/nutrients.js';
import type { Organics } from '../core/organics.js';
import { getPpm, type OrganicResourceKey } from '../resources/index.js';
import { FISH_COMPOSITION } from '../systems/fish-body.js';
import { burn, excrete, type Release } from '../systems/metabolism.js';
import { mintAmmonia } from '../systems/ammonia.js';

/** Whose gills. */
type Animal = PartOf<'gill-excretion'>;

/** What a burn or an excretion does to the water: gill NH3 and minerals in, O2 out, CO2 in. */
function releaseEffects(released: Release, water: number, cause: LoneCause, animal: Animal): Effect[] {
  const gills = { cause: 'gill-excretion', part: animal } as const;
  const effects: Effect[] = [
    ...mintAmmonia(released.ammonia, 'active', gills),
    ...WASTE_NUTRIENTS.map(
      (nutrient): Effect => ({ tier: 'active', resource: nutrient, delta: released.minerals[nutrient], ...gills })
    ),
    { tier: 'active', resource: 'oxygen', delta: -getPpm(released.oxygen, water), cause },
    { tier: 'active', resource: 'co2', delta: getPpm(released.co2, water), cause },
  ];
  return effects.filter(({ delta }) => delta !== 0);
}

export const burnEffects = (grams: number, water: number, cause: LoneCause, animal: Animal): Effect[] =>
  releaseEffects(burn(grams, FISH_COMPOSITION), water, cause, animal);

export const excretionEffects = (excess: Organics, water: number, cause: LoneCause, animal: Animal): Effect[] =>
  releaseEffects(excrete(excess), water, cause, animal);

export const poolEffect = (resource: OrganicResourceKey, organics: Organics, by: Caused): Effect[] =>
  organics.grams !== 0 ? [{ tier: 'active', resource, delta: organics, ...by }] : [];
