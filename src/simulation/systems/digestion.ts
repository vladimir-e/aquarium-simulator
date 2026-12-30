/**
 * The gut — a fish's one hunger stock. Food fills it, it digests first order
 * at its species' supply pace, and what it digests is offered to the energy budget,
 * which takes up to its assimilation ceiling and hands the rest back.
 *
 * Appetite is that ceiling in food: {p_Am}·L² over κ_X, a surface, so a fry
 * eats more for its weight than its parents. A gut holds a day of it.
 */

import type { Fish } from '../state.js';
import type { LivestockConfig } from '../config/livestock.js';
import { HOURS_PER_DAY } from '../core/clock.js';
import { hourlyDraw } from '../core/kinetics.js';
import { buildable, portion, scaleOrganics, type Organics } from '../core/organics.js';
import { sum } from '../core/sum.js';
import { assimilationCeiling, type DebHour, type DebParams, type DebState } from './deb.js';
import { FISH_COMPOSITION, fishParams } from './fish-body.js';

/** The pace a fish's budget runs at this hour: τ, its supply's, ω and its load's stress on it. */
export type Pace = Required<Pick<DebHour, 'tau' | 'supply' | 'omega' | 'stress'>>;

type Body = Pick<Fish, 'species' | 'budget'>;

/** Grams of food an hour a budget can take up. */
const intakeCeiling = (budget: DebState, p: DebParams, pace: Pace): number => assimilationCeiling(budget, p, pace) / p.kappaX;

/** Grams of food an hour its budget can take up. */
export const appetite = (fish: Body, pace: Pace): number => intakeCeiling(fish.budget, fishParams(fish), pace);

/** Grams of reserve at `body`'s composition a gram of `food` builds. */
export function reserveYield(food: Organics, body: Organics, p: Pick<DebParams, 'kappaX' | 'kappaP'>): number {
  return Math.min(p.kappaX, (1 - p.kappaP) * buildable(portion(food, 1), body));
}

/** Grams of `food` an hour whose assimilation pays `owed` grams of its upkeep. */
export function ration(fish: Pick<Fish, 'species'>, owed: number, food: Organics): number {
  return owed / reserveYield(food, FISH_COMPOSITION, fishParams(fish));
}

/** Grams of food a full gut holds: a day of its appetite. */
export function gutCapacity(fish: Body, pace: Pace): number {
  return HOURS_PER_DAY * appetite(fish, pace);
}

/** Grams the gut of an animal on this budget has room for, holding `grams`. */
export const roomPast = (grams: number, budget: DebState, p: DebParams, pace: Pace): number =>
  Math.max(0, HOURS_PER_DAY * intakeCeiling(budget, p, pace) - grams);

/** Grams it would eat this hour: the room left in its gut. */
export const gutRoom = (fish: Body & Pick<Fish, 'gut'>, pace: Pace): number =>
  roomPast(fish.gut.grams, fish.budget, fishParams(fish), pace);

export interface Shared {
  /** Grams each takes. */
  taken: number[];
  /** Grams no cap had room for. */
  overflow: number;
}

/** `amount` shared by weight; all of it overflows when nobody weighs in. */
export function shareOut(weights: readonly number[], amount: number): Shared {
  const total = sum(weights);
  if (amount <= 0 || total <= 0) return { taken: weights.map(() => 0), overflow: Math.max(0, amount) };
  return { taken: weights.map((w) => (w > 0 ? (amount * w) / total : 0)), overflow: 0 };
}

function capped(shares: readonly number[], caps: readonly number[]): Shared {
  const taken = shares.map((share, i) => Math.min(caps[i], share));
  return { taken, overflow: sum(shares.map((share, i) => share - taken[i])) };
}

/** What each gut swallows of its share of prey, up to the room left in it, and the grams that overflow. */
export function swallow(
  eaters: readonly (Body & Pick<Fish, 'gut'>)[],
  paces: readonly Pace[],
  shares: readonly number[]
): Shared {
  return capped(
    shares,
    eaters.map((eater, i) => gutRoom(eater, paces[i]))
  );
}

/** Share of a full gut under which it digests less in an hour than its budget can take up. */
export function fullPaceLine(supply: number, config: LivestockConfig): number {
  const draw = hourlyDraw(config.digestionRate * supply);
  return draw > 0 ? Math.min(1, 1 / (HOURS_PER_DAY * draw)) : 1;
}

/** What a gut digests over the hour at its supply pace. */
export function digest(gut: Organics, supply: number, config: LivestockConfig): Organics {
  return scaleOrganics(gut, hourlyDraw(config.digestionRate * supply));
}
