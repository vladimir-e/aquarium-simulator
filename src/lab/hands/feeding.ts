import { DEFAULT_CONFIG, type SimulationState } from '../../index.js';
import { dayRation, foodIn, type Chore, type Keeper } from '../../keeper/index.js';
import { keptAs } from './hand.js';

/** One feeding, measured as the keeper measures it. */
export type Feeding = Extract<Chore, { type: 'feed' }>;

export const RATION: Feeding = { type: 'feed', rations: 1 };
export const PINCH: Feeding = { type: 'feed', pinches: 1 };

/** What a tank's keeper feeds it, or a pinch where nobody does. */
export const feedingOf = (keeper: Keeper): Feeding => keptAs(keeper, 'feed') ?? PINCH;

export const gramsOf = (feeding: Feeding, state: SimulationState): number => foodIn(feeding, state, DEFAULT_CONFIG);

/** Grams some fish of a tank eat in a day, or all of them. */
export const rationOf = (state: SimulationState, fish: SimulationState['fish'] = state.fish): number => dayRation({ ...state, fish }, DEFAULT_CONFIG);

/** Grams as food is weighed: a few small fish eat milligrams. */
export function sayFood(grams: number): string {
  const mg = Math.round(1000 * grams);
  return mg >= 100 ? `${grams.toFixed(2)} g` : mg === 0 && grams > 0 ? 'under 1 mg' : `${mg} mg`;
}

const some = (count: number, one: string): string => (count === 1 ? `a ${one}` : `${count} ${one}${one === 'pinch' ? 'es' : 's'}`);

/** A feeding in a keeper's words, a share of the stock among them by what it weighs. */
export function sayFeeding(feeding: Feeding, state: SimulationState): string {
  if ('pinches' in feeding) return some(feeding.pinches, 'pinch');
  return 'rations' in feeding ? some(feeding.rations, 'ration') : sayFood(gramsOf(feeding, state));
}
