/**
 * Hunting: one law for everything the fish eat alive. Every fish searches the
 * water at a pace its surface sets, as its appetite is, and takes what it
 * meets as far as its mouth has room for it. What that clears of a prey an
 * hour, over the tank's water, is the rate its kind is lost at, a first-order
 * loss of whole animals and never a wound: a clutch loses eggs to it, a colony
 * a share of itself, and a fish carries it on the survival its age wears down.
 */

import { answersTo } from '../core/answers.js';
import { HOURS_PER_DAY } from '../core/clock.js';
import type { Fish, SimulationState } from '../state.js';
import { FISH_SPECIES_DATA } from '../livestock/species.js';
import { monodFactor } from '../core/kinetics.js';
import { addOrganics, portion, scaleOrganics, type Organics } from '../core/organics.js';
import { sum } from '../core/sum.js';
import { calculateHardscapeTotalSurface } from '../equipment/hardscape.js';
import { leafSurface } from '../plants/canopy.js';
import { shareOut, swallow, type Pace } from './digestion.js';
import { structuralLength } from './deb.js';
import { fishLength, fishSize } from './fish-body.js';

/** Litres an hour a hunter searches at 20 °C for each cm² of its structural length squared: DEB's {F_m}. */
// {F_m} is 6.5 L/d·cm², Add-my-Pet's default and the value of every entry on
// the roster.
export const SEARCH_RATE = 6.5 / HOURS_PER_DAY;

/** How steeply prey grows too quick to catch: vulnerability is `(1 − size / 100)` to this power. */
// Hand-set.
export const PREY_VULNERABILITY_EXPONENT = 4;

/** Newborn fry a cm² of hardscape and leaf hides; a bigger fish finds fewer places. */
// Hand-set. A place for one newborn in every 100 cm² of rock and leaf: a
// well-planted 30 gal hides tens, a bare one none.
export const FRY_HIDING = 0.01;

export interface Hunter {
  /** The longest prey its mouth has room for, cm. */
  reach: number;
  /** Litres of water it searches an hour. */
  search: number;
}

export function hunterOf(fish: Pick<Fish, 'species' | 'budget'>, pace: Pick<Pace, 'supply' | 'omega'>): Hunter {
  return {
    reach: FISH_SPECIES_DATA[fish.species].gape * fishLength(fish),
    search: SEARCH_RATE * structuralLength(fish.budget) ** 2 * pace.supply * pace.omega,
  };
}

/** Share of the prey this many cm long it meets that a hunter takes: all but whole of the smallest, falling smoothly to none at its reach. */
export function gapeShare(preyLength: number, reach: number): number {
  return Math.max(0, 1 - (preyLength / reach) ** 2) ** 2;
}

/** Litres an hour one hunter clears of prey this many cm long: its weight on them. */
export const clearance = (preyLength: number, { reach, search }: Hunter): number => search * gapeShare(preyLength, reach);

/**
 * Litres an hour all the hunters together clear of each prey, by its length in
 * cm. `gapeShare` is a polynomial in the prey's length, so three sums over the
 * hunters big enough to take it stand for all of them, in one sort.
 */
export function clearances(preyLengths: readonly number[], hunters: readonly Hunter[]): number[] {
  const byReach = [...hunters].sort((a, b) => b.reach - a.reach);
  const order = preyLengths.map((_, i) => i).sort((a, b) => preyLengths[b] - preyLengths[a]);
  const cleared = new Array<number>(preyLengths.length);
  let [next, whole, square, fourth] = [0, 0, 0, 0];
  for (const i of order) {
    const length = preyLengths[i];
    for (; next < byReach.length && byReach[next].reach > length; next++) {
      const { reach, search } = byReach[next];
      whole += search;
      square += search / reach ** 2;
      fourth += search / reach ** 4;
    }
    cleared[i] = Math.max(0, whole - 2 * square * length ** 2 + fourth * length ** 4);
  }
  return cleared;
}

/** How easily a fish of this size is caught as it learns to swim off: whole at no size, falling smoothly to none grown. */
export function preyVulnerability(size: number): number {
  return Math.max(0, 1 - size / 100) ** PREY_VULNERABILITY_EXPONENT;
}

/** What the tank's hunters find of an animal, a fish or one of a colony. */
export interface Prey {
  /** Share of those they reach that they catch: a fish's `preyVulnerability`, a colony's `preyExposure`. */
  catchable: number;
  /** Share of its population in the open. */
  open: number;
}

/** The rate an hour an animal is taken at, the hunters clearing `cleared` litres an hour of prey its length. */
export function huntedRate({ catchable, open }: Prey, cleared: number, waterVolume: number): number {
  return waterVolume > 0 ? (cleared / waterVolume) * catchable * open : 0;
}

/** cm² the small hide in: the hardscape and the leaves. */
export const coverSurface = ({ equipment, plants }: Pick<SimulationState, 'equipment' | 'plants'>): number =>
  calculateHardscapeTotalSurface(equipment.hardscape.items) + leafSurface(plants);

/**
 * Share of a prey population in the open, where cover hides `spots` of them:
 * a few are nearly all hidden, and the more there are the fewer find a place.
 */
export const openShare = (prey: number, spots: number): number => monodFactor(prey, spots);

/**
 * Each fish's `openShare` of its tank's `cover`. Its vulnerability is squared
 * so that N equal fish read `openShare(N, places × share)`.
 */
export function openFish(fish: readonly Fish[], cover: number): number[] {
  const vulnerable = fish.map((f) => preyVulnerability(fishSize(f)));
  const prey = sum(vulnerable);
  return vulnerable.map((share) => openShare(prey, FRY_HIDING * cover * share ** 2));
}

/** Bodies to eat, and each hunter's weight on them. */
export interface Carcass {
  bodies: Organics;
  weights: readonly number[];
}

/** A catch once some of its hunters have died: what the `living` took of it, weighted in their order, and what the dead did, which nobody eats. */
export function survivorsCatch({ bodies, weights }: Carcass, living: readonly number[]): { caught: Carcass; forfeited: Organics } {
  const left = living.map((i) => weights[i]);
  const share = sum(weights) > 0 ? sum(left) / sum(weights) : 0;
  return { caught: { bodies: scaleOrganics(bodies, share), weights: left }, forfeited: scaleOrganics(bodies, 1 - share) };
}

/**
 * All the hour's prey its hunters eat, each body shared by their weights on it
 * and each hunter fed as far as its gut has room, evenly off everything it was
 * offered: the hunters fed, and what they leave of any of the prey.
 */
export function devour(
  hunters: readonly Fish[],
  paces: readonly Pace[],
  prey: readonly Carcass[]
): { hunters: Fish[]; leftOf: (prey: Carcass) => Organics } {
  const offers = prey.map(({ bodies, weights }) => shareOut(weights, bodies.grams).taken);
  const offered = hunters.map((_, i) => sum(offers.map((offer) => offer[i])));
  const room = swallow(hunters, paces, offered).taken.map((taken, i) => (offered[i] > 0 ? taken / offered[i] : 0));
  const eaten = offers.map((offer) => offer.map((grams, i) => room[i] * grams));
  return {
    hunters: hunters.map((hunter, i) => ({
      ...hunter,
      gut: addOrganics(hunter.gut, ...prey.map(({ bodies }, k) => portion(bodies, eaten[k][i]))),
    })),
    leftOf: answersTo(prey, () => prey.map(({ bodies }, k) => portion(bodies, Math.max(0, bodies.grams - sum(eaten[k]))))),
  };
}
