/**
 * The gut — a fish's one hunger stock. Food fills it, it digests first order
 * at its species' supply pace, and what it digests is offered to the energy budget,
 * which takes up to its assimilation ceiling and hands the rest back.
 *
 * Appetite is that ceiling in food: {p_Am}·L² over κ_X, a surface, so a fry
 * eats more for its weight than its parents. A gut holds a day of it. Both are
 * counted by energy, in grams of fish, so it takes more of a leaner food.
 */

import type { Fish } from '../state.js';
import type { LivestockConfig } from '../config/livestock.js';
import { HOURS_PER_DAY } from '../core/clock.js';
import { hourlyDraw } from '../core/kinetics.js';
import { buildable, portion, scaleOrganics, type Organics } from '../core/organics.js';
import { sum } from '../core/sum.js';
import { speciesPace } from '../livestock/species.js';
import { assimilationCeiling, type DebHour, type DebParams, type DebState } from './deb.js';
import { FISH_COMPOSITION, fishParams, worthInFish } from './fish-body.js';

/** The pace a fish's budget runs at this hour: τ, its supply's, ω and its load's stress on it. */
export type Pace = Required<Pick<DebHour, 'tau' | 'supply' | 'omega' | 'stress'>>;

type Body = Pick<Fish, 'species' | 'budget'>;

/** What a budget can take up in an hour, in grams of fish. */
const intakeCeiling = (budget: DebState, p: DebParams, pace: Pace): number => assimilationCeiling(budget, p, pace) / p.kappaX;

/** What its budget can take up in an hour, in grams of fish. */
export const appetite = (fish: Body, pace: Pace): number => intakeCeiling(fish.budget, fishParams(fish), pace);

/** Grams of fish a gram of `food` is worth. */
const worthPerGram = (food: Organics): number => (food.grams > 0 ? worthInFish(food) / food.grams : 0);

/** Grams of reserve the energy in a gram of `food` builds: κ_X of it, the rest feces and the cost of digesting. */
export const energyYield = (food: Organics, p: Pick<DebParams, 'kappaX'>): number => p.kappaX * worthPerGram(food);

/** Grams of reserve a gram of `food` builds: its energy's, or less where another element runs out. */
export function reserveYield(food: Organics, p: Pick<DebParams, 'kappaX' | 'kappaP'>): number {
  return Math.min(energyYield(food, p), (1 - p.kappaP) * buildable(portion(food, 1), FISH_COMPOSITION));
}

/** Grams of `food` an hour whose assimilation pays `owed` grams of an animal's upkeep. */
export function upkeepFood(p: Pick<DebParams, 'kappaX' | 'kappaP'>, owed: number, food: Organics): number {
  return owed / reserveYield(food, p);
}

/** Grams of `food` a healthy fish of this size takes up in a day of airy water this warm: a grown one's upkeep, and a young one's growth besides. */
export function dayOfFood(fish: Body, temperatureC: number, food: Organics): number {
  const p = fishParams(fish);
  const { supply } = speciesPace(fish.species, temperatureC);
  return (HOURS_PER_DAY * assimilationCeiling(fish.budget, p, { supply, omega: 1 })) / energyYield(food, p);
}

/** What a full gut holds, in grams of fish: a day of its appetite. */
export function gutCapacity(fish: Body, pace: Pace): number {
  return HOURS_PER_DAY * appetite(fish, pace);
}

/** What the gut of an animal on this budget has room for past what it holds, in grams of fish. */
export const roomPast = (gut: Organics, budget: DebState, p: DebParams, pace: Pace): number =>
  Math.max(0, HOURS_PER_DAY * intakeCeiling(budget, p, pace) - worthInFish(gut));

/** Grams of `food` that fill so much room. */
export const filling = (room: number, food: Organics): number => (food.carbon > 0 ? room / worthPerGram(food) : 0);

/** What it would eat this hour, in grams of fish: the room left in its gut. */
export const gutRoom = (fish: Body & Pick<Fish, 'gut'>, pace: Pace): number =>
  roomPast(fish.gut, fish.budget, fishParams(fish), pace);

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

/** What each gut swallows of its share of prey, up to the room left in it, and the grams that overflow. */
export function swallow(
  eaters: readonly (Body & Pick<Fish, 'gut'>)[],
  paces: readonly Pace[],
  shares: readonly number[]
): Shared {
  const taken = shares.map((share, i) => Math.min(gutRoom(eaters[i], paces[i]), share));
  return { taken, overflow: sum(shares.map((share, i) => share - taken[i])) };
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
