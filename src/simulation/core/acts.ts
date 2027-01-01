/** What a keeper's act moves, booked as the transfers an hour's own are. */

import { produce } from 'immer';
import type { SimulationState } from '../state.js';
import { holdStock } from '../resources/held.js';
import { stockHeld, type Held, type StockKey } from '../resources/index.js';
import type { PartOf } from './causes.js';
import type { Effect } from './effects.js';
import { elements, isNoFlow, scaleOrganics, sumOrganics, type Organics } from './organics.js';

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
  return (typeof moved === 'number' ? moved === 0 : isNoFlow(moved)) ? [] : [{ tier: 'immediate', resource: stock, delta: moved, cause: 'keeper', part: act } as Effect];
}

const plus = (held: Held, more: Held): Held => (typeof held === 'number' ? held + (more as number) : sumOrganics(held, more as Organics));
const less = (held: Held, was: Held): Held => (typeof held === 'number' ? held - (was as number) : sumOrganics(held, scaleOrganics(was as Organics, -1)));

const amountsIn = (held: Held): number[] => (typeof held === 'number' ? [held] : [held.grams, ...Object.values(elements(held))]);

/** The share of a level that rounding may put it past a bound by. */
const ROUNDING = 1e-9;

/** Whether a stock ended where an act asked, but for rounding. */
function isAsAsked(landed: Held, asked: Held, was: Held): boolean {
  const [ends, before] = [amountsIn(landed), amountsIn(was)];
  return amountsIn(asked).every((level, i) => Math.abs(ends[i]! - level) <= ROUNDING * Math.max(Math.abs(level), Math.abs(before[i]!)));
}

const entriesOf = (amounts: Amounts): [StockKey, Held][] => Object.entries(amounts) as [StockKey, Held][];

/** Writes the levels an act leaves stocks at, and books what each changed by. A level past its stock's bounds is the act's mistake, and throws. */
export function moveTo(act: MovingAct, state: SimulationState, levels: Amounts): Acted {
  const landed = produce(state, (draft) => {
    for (const [stock, level] of entriesOf(levels)) holdStock(draft, stock, level);
  });
  return {
    state: landed,
    transfers: entriesOf(levels).flatMap(([stock, level]) => {
      const [was, is] = [stockHeld(state, stock), stockHeld(landed, stock)];
      if (!isAsAsked(is, level, was)) throw new RangeError(`${act}: no tank can hold ${stock} at ${JSON.stringify(level)}`);
      return book(act, stock, less(is, was));
    }),
  };
}

/** What an act puts into stocks, or under 0 takes out of them. */
export const moveBy = (act: MovingAct, state: SimulationState, amounts: Amounts): Acted =>
  moveTo(act, state, Object.fromEntries(entriesOf(amounts).map(([stock, amount]) => [stock, plus(stockHeld(state, stock), amount)])));
