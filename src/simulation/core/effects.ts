/** Transfers of matter between stocks, and the one place they are applied and held to what the stocks can. */

import { produce } from 'immer';
import type { SimulationState } from '../state.js';
import { eachAmount, moveStock } from '../resources/held.js';
import { STOCKS, type Held, type OrganicStock, type ScalarStock, type StockKey } from '../resources/index.js';
import type { Caused } from './causes.js';
import { createLog } from './logging.js';
import { isNoFlow, type Organics } from './organics.js';
import { sum } from './sum.js';

interface EffectOn<R extends StockKey, D> {
  /** The stock it moves */
  resource: R;
  /** Change amount (positive = increase, negative = decrease) */
  delta: D;
}

type ScalarEffect = EffectOn<ScalarStock, number> & Caused;

type OrganicEffect = EffectOn<OrganicStock, Organics> & Caused;

/** A move of matter into or out of a stock, by what caused it. */
export type Effect = ScalarEffect | OrganicEffect;

/** The part of a transfer that took its stock past a bound: its `delta` is what had nowhere to go, or under 0 what was not there to take. */
export type Fault = Effect;

/** A tank after something done to it, and every move of a stock it was done by. */
export interface Acted {
  state: SimulationState;
  /** What landed. */
  transfers: readonly Effect[];
  /** What did not. */
  faults: readonly Fault[];
}

export const unmoved = (state: SimulationState): Acted => ({ state, transfers: [], faults: [] });

/** What is done next to the tank an act left, booked after it. */
export function andThen({ state, transfers, faults }: Acted, act: (state: SimulationState) => Acted): Acted {
  const next = act(state);
  return { state: next.state, transfers: [...transfers, ...next.transfers], faults: [...faults, ...next.faults] };
}

/** A scalar stock moved by this much, where that is anything. */
export const moved = (resource: ScalarStock, delta: number, by: Caused): Effect[] => (delta === 0 ? [] : [{ resource, delta, ...by }]);

/** An organic stock moved by this much, where that is anything. */
export const movedOrganics = (resource: OrganicStock, delta: Organics, by: Caused): Effect[] => (isNoFlow(delta) ? [] : [{ resource, delta, ...by }]);

export const isNothing = (held: Held): boolean => (typeof held === 'number' ? held === 0 : isNoFlow(held));

function byStock(effects: readonly Effect[]): Map<StockKey, Held[]> {
  const deltas = new Map<StockKey, Held[]>();
  for (const { resource, delta } of effects) {
    const moves = deltas.get(resource);
    if (moves) moves.push(delta);
    else deltas.set(resource, [delta]);
  }
  return deltas;
}

/** The share of every move toward the bound a stock went `past` that did not land: one for them all, so none is served first. */
const shareLost = (past: Held, deltas: readonly Held[]): Held =>
  eachAmount((over, ...moves) => (over === 0 ? 0 : over / sum(moves.filter((move) => move * over > 0))), past, ...deltas);

/** A fault as the log tells it. */
export function faultText({ resource, delta, cause, part }: Fault): string {
  const { name, unit } = STOCKS[resource];
  const amount = typeof delta === 'number' ? delta : delta.grams;
  const by = part === undefined ? cause : `${cause} (${part})`;
  if (amount === 0) return `The content of ${name} fell short for ${by}`;
  const much = `${Number(Math.abs(amount).toPrecision(3))} ${unit}`;
  return amount > 0 ? `No room for ${much} of ${name} from ${by}` : `No ${much} of ${name} there for ${by} to take`;
}

/**
 * Applies a batch of effects, each stock's deltas netted across the batch
 * before its bounds hold it, so no effect's place in the batch decides what the
 * stock ends at. What would take a stock past a bound does not land: the
 * transfers are what did, the faults what did not, and each fault is an error
 * on the tank's log. `levels` are what the effects bring stocks to, where that
 * is what was asked and they are only the way there.
 */
export function applyEffects(state: SimulationState, effects: readonly Effect[], levels: { [K in StockKey]?: Held<K> } = {}): Acted {
  if (effects.length === 0) return unmoved(state);

  const overrun = new Map<StockKey, { past: Held; share: Held }>();
  const moved = produce(state, (draft) => {
    for (const [stock, deltas] of byStock(effects)) {
      const past = moveStock(draft, stock, deltas, levels[stock]);
      if (!isNothing(past)) overrun.set(stock, { past, share: shareLost(past, deltas) });
    }
  });
  if (overrun.size === 0) return { state: moved, transfers: effects, faults: [] };

  const split = effects.map((effect) => {
    const over = overrun.get(effect.resource);
    if (over === undefined) return { landed: effect, lost: null };
    const lost = eachAmount((delta, past, share) => (delta * past > 0 ? delta * share : 0), effect.delta, over.past, over.share);
    const landed = eachAmount((delta, short) => delta - short, effect.delta, lost);
    return { landed: { ...effect, delta: landed } as Effect, lost: { ...effect, delta: lost } as Fault };
  });
  const faults = split.flatMap(({ lost }) => (lost === null || isNothing(lost.delta) ? [] : [lost]));
  return {
    state: produce(moved, (draft) => void draft.logs.push(...faults.map((fault) => createLog(draft.tick, fault.cause, 'error', faultText(fault))))),
    transfers: split.map(({ landed }) => landed).filter(({ delta }) => !isNothing(delta)),
    faults,
  };
}
