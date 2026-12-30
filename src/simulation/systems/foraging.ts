/**
 * Eating from a pool — every animal that eats from one asks at once, and what
 * the pool has goes round by what each asks, so none eats before another.
 */

import { metFraction } from '../core/kinetics.js';
import { portion, type Organics } from '../core/organics.js';
import { sum } from '../core/sum.js';

/** What an animal asks of one pool. */
export interface Ask {
  /** Grams it would eat of a pool it had no trouble finding: the room left in its gut. */
  room: number;
  /** Share of that it finds in the pool as the hour starts, 0–1. */
  share: number;
}

/** What each ask gets of the pool, in the order handed in. */
export function serve(asks: readonly Ask[], pool: Organics): Organics[] {
  const met = metFraction(asks.map(({ room }) => room), asks.map(({ share }) => share), pool.grams);
  return asks.map(({ room, share }) => portion(pool, room * share * met));
}

/**
 * Share of its room a forager fills from each of several foods: a Monod on all
 * of them together, each counted at its density over the density it alone would
 * half-fill the forager at, so plenty of one leaves less room for the rest.
 */
export function forageShares<K extends string>(
  densities: Readonly<Record<K, number>>,
  halfSaturations: Readonly<Record<K, number>>
): Record<K, number> {
  const foods = Object.keys(densities) as K[];
  const found = foods.map((food) => densities[food] / halfSaturations[food]);
  const all = 1 + sum(found);
  return Object.fromEntries(foods.map((food, i) => [food, found[i] / all])) as Record<K, number>;
}
