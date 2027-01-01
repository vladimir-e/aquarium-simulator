/**
 * What an hour makes of each fish: its health and its survival moved on,
 * whether it lives, and where it does not, what it died of and what it leaves.
 *
 * Its survival is worn by its age, the DEB hazard, and by the fish that hunt it
 * (`hunt.ts`): two rates on one stock.
 */

import type { Clutch, Fish } from '../state.js';
import { addOrganics, portion, type Organics } from '../core/organics.js';
import type { AnimalTank } from '../systems/animal-health.js';
import { clutchOrganics } from '../systems/clutch.js';
import { FISH_COMPOSITION, fishLength, fishOrganics } from '../systems/fish-body.js';
import { computeFishVitality } from '../systems/fish-health.js';
import type { FishHour } from '../systems/metabolism.js';
import { clearance } from '../systems/predation.js';
import type { VitalityResult } from '../systems/vitality.js';
import { bitesOf, survivingBites, type FishHunter, type Kill, type Stalked } from './hunt.js';
import { FISH_SPECIES_DATA } from './species.js';

/** What a fish ate in the hour. */
export interface FishMeal {
  food: Organics;
  carrion: Organics;
}

/** A fish's hour on one level of oxygen, and what it ate in it. */
export interface FishResponse extends FishMeal {
  /** The fish as the hour found it. */
  found: Fish;
  hour: FishHour;
}

/** A fish's hour lived out. */
export interface JudgedFish extends FishResponse, Stalked {
  vitality: VitalityResult;
  /** The fish the hour leaves, alive or dead. */
  after: Fish;
  /** Its survival fell below the draw it was born with. */
  isWorn: boolean;
  isDead: boolean;
}

/** One hour of a fish's health and survival: it dies when its health reaches 0 or its survival falls below its draw. */
export function judgeFish<F extends FishResponse & Stalked>(fish: F, tank: AnimalTank): F & JudgedFish {
  const { found, hour, food, carrion, hunted } = fish;
  const vitality = computeFishVitality(found, hour, tank);
  const after: Fish = {
    ...hour.fish,
    gut: addOrganics(hour.fish.gut, food, carrion),
    health: vitality.newCondition,
    survival: found.survival * Math.exp(-found.budget.hazard) * Math.exp(-hunted),
  };
  const isWorn = after.survival < after.survivalDraw;
  return { ...fish, vitality, after, isWorn, isDead: vitality.newCondition <= 0 || isWorn };
}

/** Share of a dead fish its hunters caught: that of the wear they did, where wear is what killed it. */
const caughtShare = ({ found, isWorn, hunted }: JudgedFish): number =>
  isWorn && hunted > 0 ? hunted / (hunted + found.budget.hazard) : 0;

/** Share of a fish's damage this hour that one stressor did. */
function damageShare({ breakdown: { damageRate, stressors } }: VitalityResult, key: string): number {
  const amount = stressors.find((factor) => factor.key === key)?.amount ?? 0;
  return damageRate > 0 ? amount / damageRate : 0;
}

/** A dead fish as the log names it, with what did most to kill it. */
export function sayDead(dead: JudgedFish): string {
  const { found, vitality, isWorn } = dead;
  const cause =
    caughtShare(dead) > 0.5
      ? ' (eaten)'
      : isWorn || damageShare(vitality, 'age') > 0.5
        ? ' (old age)'
        : damageShare(vitality, 'starvation') > 0.5
          ? ' (starved)'
          : '';
  return `${FISH_SPECIES_DATA[found.species].name}${cause}`;
}

/** Grams of brood each mother carries, by her id. */
export function broodsCarried(clutches: readonly Clutch[]): ReadonlyMap<string, number> {
  const carried = new Map<string, number>();
  for (const clutch of clutches) {
    const mother = clutch.motherId;
    if (mother !== undefined) carried.set(mother, (carried.get(mother) ?? 0) + clutchOrganics(clutch));
  }
  return carried;
}

/**
 * What a dead fish leaves, its body and the `brood` it carried and its gut: its
 * hunters' kill in the share they caught, as far as they are `living` to eat
 * it, and the rest left lying.
 */
export function remainsOf(
  dead: JudgedFish,
  brood: number,
  hunters: readonly FishHunter[],
  living: ReadonlySet<string>
): { kill: Kill; rest: Organics } {
  const whole = addOrganics(portion(FISH_COMPOSITION, fishOrganics(dead.after) + brood), dead.after.gut);
  const length = fishLength(dead.found);
  const { bites, share } = survivingBites(bitesOf(hunters, (hunter) => clearance(length, hunter)), dead.cleared, living);
  const eaten = caughtShare(dead) * share;
  return {
    kill: { bodies: portion(whole, eaten * whole.grams), bites },
    rest: portion(whole, (1 - eaten) * whole.grams),
  };
}
