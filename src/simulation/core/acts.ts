/** What a keeper's act moves, booked as the transfers an hour's own are. */

import type { SimulationState } from '../state.js';
import { eachAmount } from '../resources/held.js';
import { stockHeld, type Held, type StockKey } from '../resources/index.js';
import type { PartOf } from './causes.js';
import { applyEffects, isNothing, type Effect, type Landed } from './effects.js';

/** An act that moves a stock, as its transfers name it. */
export type MovingAct = PartOf<'keeper'>;

/** So much of each of some stocks. */
export type Amounts = { [K in StockKey]?: Held<K> };

/** What an act moved of a stock, under 0 where it left, as the transfer that says so. */
export const book = (act: MovingAct, stock: StockKey, moved: Held): Effect[] =>
  isNothing(moved) ? [] : [{ resource: stock, delta: moved, cause: 'keeper', part: act } as Effect];

const entriesOf = (amounts: Amounts): [StockKey, Held][] => Object.entries(amounts) as [StockKey, Held][];

/** What an act puts into stocks, or under 0 takes out of them. */
export const moveBy = (act: MovingAct, state: SimulationState, amounts: Amounts): Landed =>
  applyEffects(state, entriesOf(amounts).flatMap(([stock, amount]) => book(act, stock, amount)));

/** Brings stocks to the levels an act leaves them at. */
export const moveTo = (act: MovingAct, state: SimulationState, levels: Amounts): Landed =>
  applyEffects(
    state,
    entriesOf(levels).flatMap(([stock, level]) => book(act, stock, eachAmount((to, from) => to - from, level, stockHeld(state, stock)))),
    levels
  );
