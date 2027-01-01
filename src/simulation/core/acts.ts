/** What a keeper's act moves, booked as the transfers an hour's own are. */

import type { SimulationState } from '../state.js';
import { isOrganicStock, stockHeld, type Held, type StockKey } from '../resources/index.js';
import type { PartOf } from './causes.js';
import { applyEffects, type Effect } from './effects.js';
import { scaleOrganics, sumOrganics, type Organics } from './organics.js';

/** An act that moves a stock, as its transfers name it. */
export type MovingAct = PartOf<'keeper'>;

/** A tank after something done to it, and every move of a stock it was done by. */
export interface Acted {
  state: SimulationState;
  transfers: readonly Effect[];
}

export const unmoved = (state: SimulationState): Acted => ({ state, transfers: [] });

export const land = (state: SimulationState, moves: readonly Effect[]): Acted => ({ state: applyEffects(state, moves), transfers: moves });

/** What is done next to the tank an act left, booked after it. */
export function andThen({ state, transfers }: Acted, act: (state: SimulationState) => Acted): Acted {
  const next = act(state);
  return { state: next.state, transfers: [...transfers, ...next.transfers] };
}

/** What an act puts into a stock, or under 0 takes out of it. */
export function moveBy<K extends StockKey>(act: MovingAct, stock: K, delta: Held<K>): Effect[] {
  const amount = typeof delta === 'number' ? delta : delta.grams;
  return amount === 0 ? [] : [{ tier: 'immediate', resource: stock, delta, cause: 'keeper', part: act } as Effect];
}

/** What takes a stock to a level. */
export function moveTo<K extends StockKey>(act: MovingAct, state: SimulationState, stock: K, level: Held<K>): Effect[] {
  const held = stockHeld(state, stock);
  const delta = isOrganicStock(stock) ? sumOrganics(level as Organics, scaleOrganics(held as Organics, -1)) : (level as number) - (held as number);
  return moveBy(act, stock, delta as Held<K>);
}
