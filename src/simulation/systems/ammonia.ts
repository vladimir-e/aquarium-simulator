/** Organic nitrogen as the ammonia it comes to. */

import type { Caused } from '../core/causes.js';
import type { Effect, EffectTier } from '../core/effects.js';
import { alkalinityMoved, MW_NH3, NO3_TO_NH3_MASS_RATIO, PROTONS_PER_N } from '../core/chemistry.js';
import type { Organics } from '../core/organics.js';

/**
 * mg of NH₃ minted from organic nitrogen — at the gills, or out of a rotting
 * pool — as effects, with the KH its proton returns.
 */
export function mintAmmonia(ammonia: number, tier: EffectTier, by: Caused): Effect[] {
  return [
    { tier, resource: 'ammonia', delta: ammonia, ...by },
    { tier, resource: 'kh', delta: alkalinityMoved(ammonia / MW_NH3, PROTONS_PER_N.mint), ...by },
  ];
}

/** mg of NH₃ the nitrogen in these organics mints. */
export function ammoniaIn(organics: Organics): number {
  return organics.nutrients.nitrate * NO3_TO_NH3_MASS_RATIO;
}
