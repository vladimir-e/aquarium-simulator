/** What an animal's hour does to the water, as effects. */

import type { Effect, EffectPart } from '../core/effects.js';
import { WASTE_NUTRIENTS } from '../config/nutrients.js';
import type { Organics } from '../core/organics.js';
import { getPpm, type OrganicResourceKey } from '../resources/index.js';
import { FISH_COMPOSITION } from '../systems/fish-body.js';
import { burn, excrete, type Release } from '../systems/metabolism.js';
import { mintAmmonia } from '../systems/ammonia.js';

/** Source of everything that leaves an animal through its gills. */
export const GILL_EXCRETION = 'gill-excretion';

/** Whose gills. */
type Animal = Extract<EffectPart, 'fish' | 'colonies'>;

/** What a burn or an excretion does to the water: gill NH3 and minerals in, O2 out, CO2 in. */
function releaseEffects(released: Release, water: number, source: string, animal: Animal): Effect[] {
  const effects: Effect[] = [
    ...mintAmmonia(released.ammonia, 'active', GILL_EXCRETION, animal),
    ...WASTE_NUTRIENTS.map(
      (nutrient): Effect => ({ tier: 'active', resource: nutrient, delta: released.minerals[nutrient], source: GILL_EXCRETION, part: animal })
    ),
    { tier: 'active', resource: 'oxygen', delta: -getPpm(released.oxygen, water), source },
    { tier: 'active', resource: 'co2', delta: getPpm(released.co2, water), source },
  ];
  return effects.filter(({ delta }) => delta !== 0);
}

export const burnEffects = (grams: number, water: number, source: string, animal: Animal): Effect[] =>
  releaseEffects(burn(grams, FISH_COMPOSITION), water, source, animal);

export const excretionEffects = (excess: Organics, water: number, source: string, animal: Animal): Effect[] =>
  releaseEffects(excrete(excess), water, source, animal);

export const poolEffect = (resource: OrganicResourceKey, organics: Organics, source: string, part?: Animal): Effect[] =>
  organics.grams !== 0 ? [{ tier: 'active', resource, delta: organics, source, part }] : [];
