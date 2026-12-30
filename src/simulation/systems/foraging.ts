/**
 * Eating from a pool — every animal that eats from one asks at once, each
 * finding the food on its own curve.
 */

import { monodFactor, stockLeft } from '../core/kinetics.js';
import { portion, type Organics } from '../core/organics.js';
import { sum } from '../core/sum.js';

/** What an animal asks of one pool. */
export interface Ask {
  /** Grams it would eat of a pool it had no trouble finding: the room left in its gut. */
  room: number;
  /** Share of that it finds in the pool as the hour starts, 0–1. */
  share: number;
}

/**
 * What each ask gets of the pool, in the order handed in: every eater on its
 * own Monod curve, read at the level the pool ends on, so a slow forager never
 * slows a quick one. Those that find all they ask fill up while the pool
 * lasts, and share it by their room where it doesn't.
 */
export function serve(asks: readonly Ask[], pool: Organics): Organics[] {
  if (pool.grams <= 0) return asks.map(() => portion(pool, 0));
  const certain = sum(asks.map(({ room, share }) => (share < 1 ? 0 : room)));
  if (certain >= pool.grams) {
    return asks.map(({ room, share }) => portion(pool, share < 1 ? 0 : (pool.grams * room) / certain));
  }
  const drawn = ({ room, share }: Ask, left: number): number =>
    share < 1 ? room * monodFactor(left, pool.grams * (1 / share - 1)) : room;
  const foragers = asks.filter(({ share }) => share < 1);
  const left = stockLeft(pool.grams - certain, (level) => sum(foragers.map((ask) => drawn(ask, level))));
  return asks.map((ask) => portion(pool, drawn(ask, left)));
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
