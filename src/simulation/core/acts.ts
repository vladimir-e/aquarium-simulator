/** What a keeper's act moves, booked as the transfers an hour's own are. */

import { produce } from 'immer';
import type { SimulationState } from '../state.js';
import { holdStock } from '../resources/held.js';
import { stockHeld, type Held, type StockKey } from '../resources/index.js';
import type { PartOf } from './causes.js';
import type { Effect } from './effects.js';
import { scaleOrganics, sumOrganics, type Organics } from './organics.js';

/** An act that moves a stock, as its transfers name it. */
export type MovingAct = PartOf<'keeper'>;

/** A tank after something done to it, and every move of a stock it was done by. */
export interface Acted {
  state: SimulationState;
  transfers: readonly Effect[];
}

/** So much of each of some stocks. */
export type Amounts = { [K in StockKey]?: Held<K> };

export const unmoved = (state: SimulationState): Acted => ({ state, transfers: [] });

/** What is done next to the tank an act left, booked after it. */
export function andThen({ state, transfers }: Acted, act: (state: SimulationState) => Acted): Acted {
  const next = act(state);
  return { state: next.state, transfers: [...transfers, ...next.transfers] };
}

/** What an act moved of a stock, under 0 where it left, as the transfer that says so. */
export function book(act: MovingAct, stock: StockKey, moved: Held): Effect[] {
  const amount = typeof moved === 'number' ? moved : moved.grams;
  return amount === 0 ? [] : [{ tier: 'immediate', resource: stock, delta: moved, cause: 'keeper', part: act } as Effect];
}

const plus = (held: Held, more: Held): Held => (typeof held === 'number' ? held + (more as number) : sumOrganics(held, more as Organics));
const less = (held: Held, was: Held): Held => (typeof held === 'number' ? held - (was as number) : sumOrganics(held, scaleOrganics(was as Organics, -1)));

const entriesOf = (amounts: Amounts): [StockKey, Held][] => Object.entries(amounts) as [StockKey, Held][];

/** Writes the levels an act leaves stocks at, as far as their bounds let it, and books what each changed by. */
export function moveTo(act: MovingAct, state: SimulationState, levels: Amounts): Acted {
  const landed = produce(state, (draft) => {
    for (const [stock, level] of entriesOf(levels)) holdStock(draft, stock, level);
  });
  return { state: landed, transfers: entriesOf(levels).flatMap(([stock]) => book(act, stock, less(stockHeld(landed, stock), stockHeld(state, stock)))) };
}

/** What an act puts into stocks, or under 0 takes out of them. */
export const moveBy = (act: MovingAct, state: SimulationState, amounts: Amounts): Acted =>
  moveTo(act, state, Object.fromEntries(entriesOf(amounts).map(([stock, amount]) => [stock, plus(stockHeld(state, stock), amount)])));
