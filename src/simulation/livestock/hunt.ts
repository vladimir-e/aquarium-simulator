/**
 * What the fish hunt in an hour, on the one law of `systems/predation.ts`:
 * the tank's fish as hunters, what each clears of a prey, and who eats the
 * catch. Each prey keeps only how it dies of it: the fish and the grown of a
 * colony here at the hour's pace, a colony's young as it opens, and the eggs
 * once the hour is over.
 */

import { answersTo } from '../core/answers.js';
import { addOrganics, portion, scaleOrganics, type Organics } from '../core/organics.js';
import { sum } from '../core/sum.js';
import type { Fish } from '../state.js';
import { gutRoom, shareOut, type Pace } from '../systems/digestion.js';
import { fishLength, fishSize } from '../systems/fish-body.js';
import { clearances, hunterOf, huntedRate, openFish, preyVulnerability, type Hunter } from '../systems/predation.js';

/** One fish of the tank as a hunter. */
export interface FishHunter extends Hunter {
  /** The fish's id. */
  id: string;
}

export const fishHunter = (fish: Fish, pace: Pick<Pace, 'supply' | 'omega'>): FishHunter => ({ id: fish.id, ...hunterOf(fish, pace) });

/** What one hunter clears of some prey in an hour: its weight on the catch. */
export interface Bite {
  /** The fish's id. */
  hunter: string;
  /** L */
  litres: number;
}

export const bitesOf = (hunters: readonly FishHunter[], clears: (hunter: FishHunter) => number): Bite[] =>
  hunters.map((hunter) => ({ hunter: hunter.id, litres: clears(hunter) }));

/** The hunt as one fish of the tank meets it. */
export interface Stalked {
  /** The rate an hour the larger fish take it at. */
  hunted: number;
  /** Litres an hour they clear of prey its length, all together. */
  cleared: number;
}

/** Each of the tank's fish as the prey of these hunters, hiding in this much `cover`. */
export function stalk<F extends { found: Fish }>(fish: readonly F[], hunters: readonly FishHunter[], cover: number, water: number): (F & Stalked)[] {
  const bodies = fish.map(({ found }) => found);
  const cleared = clearances(bodies.map(fishLength), hunters);
  const open = openFish(bodies, cover);
  return fish.map((one, i) => ({
    ...one,
    cleared: cleared[i],
    hunted: huntedRate({ catchable: preyVulnerability(fishSize(one.found)), open: open[i] }, cleared[i], water),
  }));
}

/** Bodies for the hunters that bit them to eat. */
export interface Kill {
  bodies: Organics;
  bites: readonly Bite[];
}

/**
 * The hunters still `living` of those that cleared this much between them, and
 * the share of the catch they made: what a hunter that died the same hour
 * caught, nobody eats.
 */
export function survivingBites(bites: readonly Bite[], cleared: number, living: ReadonlySet<string>): { bites: Bite[]; share: number } {
  const left = bites.filter(({ hunter }) => living.has(hunter));
  return { bites: left, share: cleared > 0 ? Math.min(1, sum(left.map(({ litres }) => litres)) / cleared) : 0 };
}

/** What the hunters still `living` eat of a catch, and what the dead leave of it. */
export function survivorsCatch({ bodies, bites }: Kill, living: ReadonlySet<string>): { kill: Kill; forfeited: Organics } {
  const { bites: left, share } = survivingBites(bites, sum(bites.map(({ litres }) => litres)), living);
  return { kill: { bodies: scaleOrganics(bodies, share), bites: left }, forfeited: scaleOrganics(bodies, 1 - share) };
}

/** A fish with the pace its gut runs at. */
export interface Eater {
  fish: Fish;
  pace: Pace;
}

/**
 * All the hour's kills eaten by the hunters that made them, each body shared by
 * their weights on it and each hunter fed as far as its gut has room, evenly
 * off everything it was offered: the hunters fed, and what they leave of any of
 * the kills.
 */
export function devour(hunters: readonly Eater[], kills: readonly Kill[]): { fed: Fish[]; leftOf: (kill: Kill) => Organics } {
  const offeredOf = answersTo(kills, (asked) =>
    asked.map(({ bodies, bites }) => {
      const { taken } = shareOut(bites.map(({ litres }) => litres), bodies.grams);
      return new Map(bites.map(({ hunter }, i) => [hunter, taken[i]]));
    })
  );
  const roomOf = new Map(
    hunters.map(({ fish, pace }) => {
      const offered = sum(kills.map((kill) => offeredOf(kill).get(fish.id) ?? 0));
      return [fish.id, offered > 0 ? Math.min(gutRoom(fish, pace), offered) / offered : 0];
    })
  );
  const eaten = (hunter: string, offered: number): number => roomOf.get(hunter)! * offered;
  return {
    fed: hunters.map(({ fish }) => ({
      ...fish,
      gut: addOrganics(fish.gut, ...kills.map((kill) => portion(kill.bodies, eaten(fish.id, offeredOf(kill).get(fish.id) ?? 0)))),
    })),
    leftOf: (kill): Organics => {
      const gone = sum([...offeredOf(kill)].map(([hunter, grams]) => eaten(hunter, grams)));
      return portion(kill.bodies, Math.max(0, kill.bodies.grams - gone));
    },
  };
}
