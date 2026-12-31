import { fishMass, totalFishMass, type SimulationState } from '../simulation/index.js';
import type { Chore } from './schedule.js';

type Fish = SimulationState['fish'];

/**
 * Share of its weight a day a fish of one gram is fed, dry food. It is upkeep
 * measured: a neon of 0.18 g holds its weight on 3.8 mg a day at 26 °C (Pannevis
 * & Earle, J. Nutr. 124:2616S, 1994, as tabled by Sales & Janssens, Aquat. Living
 * Resour. 16:533, 2003). The same table's danios, kribensis and gouramis stand
 * under upper bounds of 2.4 % at 0.3 g, 1.0 % at 1 g and 1.5 % at 1.9 g.
 */
const RATION_AT_ONE_GRAM = 0.014;

/** How food goes with weight: Jobling's exponent of consumption, and near the 0.79 of a resting teleost's oxygen. */
const RATION_EXPONENT = 0.75;

/** Grams of dry food a day that keep these fish at their weight in warm water: small fish eat more for theirs. */
export const dayRation = (fish: Fish): number =>
  fish.reduce((grams, each) => grams + RATION_AT_ONE_GRAM * fishMass(each) ** RATION_EXPONENT, 0);

/** Grams of food a feeding puts in a tank of these fish. */
export function foodIn(chore: Extract<Chore, { type: 'feed' }>, fish: Fish): number {
  if ('amount' in chore) return chore.amount;
  return 'rations' in chore ? chore.rations * dayRation(fish) : chore.shareOfStock * totalFishMass(fish);
}
