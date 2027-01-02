/**
 * Broods from the brood buffer, in bouts. An egg-layer spawns once her buffer
 * holds a clutch; a livebearer once it holds a whole egg, and only while she
 * carries no brood. The males of her species father as many of her eggs as
 * their own buffers pay for, at their species' share of an egg's content; the
 * fathered eggs become her clutch and the rest stay with her. A spawn moves
 * what the buffers hold and burns nothing.
 */

import type { Clutch, Fish } from '../state.js';
import { FISH_SPECIES_DATA } from '../livestock/species.js';
import type { FishSpecies } from '../tank/species.js';
import { sum } from '../core/sum.js';
import { drawBroodBuffer, eggsReady, type DebState } from './deb.js';
import { fishParams } from './fish-body.js';

type Parent = Pick<Fish, 'id' | 'species' | 'sex' | 'budget'>;

/** Eggs ready at which a female spawns: an egg-layer's clutch, a livebearer's first whole egg. */
export function spawnsAt(species: FishSpecies): number {
  const { breeding } = FISH_SPECIES_DATA[species];
  return breeding.mode === 'livebearer' ? 1 : breeding.clutchSize;
}

/** Whether a female has a bout ready and carries no brood. */
export function readyToBrood(fish: Parent, clutches: readonly Pick<Clutch, 'motherId'>[]): boolean {
  return (
    fish.sex === 'female' &&
    eggsReady(fish.budget, fishParams(fish)) >= spawnsAt(fish.species) &&
    !clutches.some((clutch) => clutch.motherId === fish.id)
  );
}

/** Grams of brood buffer a male pays for each egg he fathers. */
function fatheringCost(male: Pick<Fish, 'species'>): number {
  return FISH_SPECIES_DATA[male.species].breeding.maleShare * fishParams(male).E0;
}

/** Eggs a male's buffer can father. */
export function offspringFathered(male: Pick<Fish, 'species' | 'budget'>): number {
  return male.budget.broodBuffer / fatheringCost(male);
}

/** Whether a male has a buffer to pay his share of a brood from. */
export function paysTowardBrood(male: Pick<Fish, 'sex' | 'species' | 'budget'>): boolean {
  return male.sex === 'male' && offspringFathered(male) > 0;
}

/** A parent once the bout is over, `budget` what it left of its own. */
interface Spent<P extends Parent> {
  parent: P;
  budget: DebState;
}

/** A female once the bout is over. */
interface Laid<P extends Parent> extends Spent<P> {
  /** Fathered eggs she lays as a clutch. */
  offspring: number;
}

export interface Brood<P extends Parent> {
  females: Laid<P>[];
  males: Spent<P>[];
  /** Grams the males shed fathering it. */
  milt: number;
}

/**
 * Whole offspring for each female: `fathered` shared in proportion to her
 * eggs, the floors topped up by largest remainder, ties broken by id.
 */
function apportion(females: readonly Parent[], eggs: readonly number[], fathered: number): number[] {
  const laid = sum(eggs);
  const quotas = eggs.map((n) => (laid > 0 ? (n * fathered) / laid : 0));
  const shares = quotas.map(Math.floor);
  const remainder = (i: number): number => quotas[i] - shares[i];
  const order = females
    .map((_, i) => i)
    .sort((a, b) => remainder(b) - remainder(a) || females[a].id.localeCompare(females[b].id));
  for (const i of order.slice(0, Math.max(0, Math.floor(fathered) - sum(shares)))) shares[i]++;
  return shares;
}

/**
 * The ready females of one species spawn together. The males father as many of
 * their eggs as their buffers pay for between them, shared back to each female
 * in proportion to her eggs, each male paying the same share of what his could.
 */
export function brood<P extends Parent>(females: readonly P[], males: readonly P[]): Brood<P> {
  const eggs = females.map((female) => eggsReady(female.budget, fishParams(female)));
  const fathering = sum(males.map(offspringFathered));
  const offspring = apportion(females, eggs, Math.min(sum(eggs), fathering));
  const paidShare = fathering > 0 ? sum(offspring) / fathering : 0;
  const paid = males.map((parent) => ({ parent, ...drawBroodBuffer(parent.budget, paidShare * parent.budget.broodBuffer) }));

  return {
    females: females.map((parent, i) => ({
      parent,
      offspring: offspring[i],
      budget: drawBroodBuffer(parent.budget, offspring[i] * fishParams(parent).E0).state,
    })),
    males: paid.map(({ parent, state }) => ({ parent, budget: state })),
    milt: sum(paid.map(({ drawn }) => drawn)),
  };
}
