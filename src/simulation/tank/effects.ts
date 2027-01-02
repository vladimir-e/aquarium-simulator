/** Transfers of matter between stocks, and the one place they are applied and held to what the stocks can. */

import { produce } from 'immer';
import type { SimulationState } from './state.js';
import { eachAmount, isAmount, moveStock } from './resources/held.js';
import { STOCKS, type Held, type OrganicStock, type ScalarStock, type StockKey } from './resources/index.js';
import type { Caused } from './causes.js';
import type { LogEntry } from './logging.js';
import { isNoFlow, type Organics } from '../base/organics.js';
import { sum } from '../base/sum.js';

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

interface FaultOn<R extends StockKey, P> {
  /** The stock it was asked of */
  resource: R;
  /** What had nowhere to go, or under 0 what was not there to take. */
  past: P;
  /** The bound it went past; null where it, or all that was asked of the stock together, came to no finite amount. */
  bound: 'max' | 'min' | null;
}

/** The part of a transfer that took its stock past a bound, and did not land: the whole of one that asked for no finite amount. */
export type Fault = (FaultOn<ScalarStock, number> | FaultOn<OrganicStock, Organics>) & Caused;

/** A tank some transfers have been asked of. */
export interface Landed {
  state: SimulationState;
  /** What landed. */
  transfers: readonly Effect[];
  /** What did not. */
  faults: readonly Fault[];
}

/** A tank after something done to it, with every move of a stock it was done by and the lines it has for the log. */
export interface Acted extends Landed {
  /** What it has to say, oldest first, however little of it the tank keeps. `closeLog` puts it on `state.logs`. */
  logs: readonly LogEntry[];
}

export const unmoved = (state: SimulationState): Acted => ({ state, transfers: [], faults: [], logs: [] });

/** What moves next in the tank a move left, booked after it. */
export function landNext({ state, transfers, faults }: Landed, move: (state: SimulationState) => Landed): Landed {
  const next = move(state);
  return { state: next.state, transfers: [...transfers, ...next.transfers], faults: [...faults, ...next.faults] };
}

/** What is done next to the tank an act left, booked and told after it. */
export function andThen(done: Acted, act: (state: SimulationState) => Acted): Acted {
  const next = act(done.state);
  return { ...landNext(done, () => next), logs: [...done.logs, ...next.logs] };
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

/**
 * What does not land of each move of a stock that they took this far `past` a
 * bound: one share of every move toward it, so none is served first, and all of
 * every move where together they left no finite level.
 */
function shortfall(past: Held | null, deltas: readonly Held[]): (delta: Held) => Held {
  if (past === null) return (delta) => delta;
  const share = eachAmount((over, ...moves) => (over === 0 ? 0 : over / sum(moves.filter((move) => move * over > 0))), past, ...deltas);
  return (delta) => eachAmount((move, over, lost) => (move * over > 0 ? move * lost : 0), delta, past, share);
}

const weightOf = (held: Held): number => (typeof held === 'number' ? held : held.grams);

const asFault = ({ delta: _, ...asked }: Effect, past: Held, isBounded: boolean): Fault =>
  ({ ...asked, past, bound: !isBounded ? null : weightOf(past) > 0 ? 'max' : 'min' }) as Fault;

/** A fault as the log tells it. */
export function faultText(fault: Fault): string {
  const { resource, past, bound, cause, part } = fault;
  const { name, unit } = STOCKS[resource];
  const amount = weightOf(past);
  const by = part === undefined ? cause : `${cause} (${part})`;
  if (bound === null) return `No finite amount of ${name} asked for by ${by}`;
  if (amount === 0) return `The content of ${name} fell short for ${by}`;
  const much = `${Number(Math.abs(amount).toPrecision(3))} ${unit}`;
  if (resource === 'temperature') return `The water taken ${much} past its ${amount > 0 ? 'warmest' : 'coldest'} by ${by}`;
  return amount > 0 ? `No room for ${much} of ${name} from ${by}` : `No ${much} of ${name} there for ${by} to take`;
}

/**
 * Applies a batch of effects, each stock's deltas netted across the batch
 * before its bounds hold it, so no effect's place in the batch decides what the
 * stock ends at. What would take a stock past a bound does not land: the
 * transfers are what did, the faults what did not. `levels` are what the
 * effects bring stocks to, where that is what was asked and they are only the
 * way there. One of no finite amount is a fault whole, and the rest land as if
 * it had not been asked.
 */
export function applyEffects(state: SimulationState, effects: readonly Effect[], levels: { [K in StockKey]?: Held<K> } = {}): Landed {
  if (effects.length === 0) return unmoved(state);
  const amountless = new Set(effects.filter(({ delta }) => !isAmount(delta)));
  if (amountless.size > 0) {
    const landed = applyEffects(state, effects.filter((effect) => !amountless.has(effect)), levels);
    return { ...landed, faults: [...[...amountless].map((effect) => asFault(effect, effect.delta, false)), ...landed.faults] };
  }

  const overrun = new Map<StockKey, { lostOf: (delta: Held) => Held; isBounded: boolean }>();
  const after = produce(state, (draft) => {
    for (const [stock, deltas] of byStock(effects)) {
      const past = moveStock(draft, stock, deltas, levels[stock]);
      if (past === null || !isNothing(past)) overrun.set(stock, { lostOf: shortfall(past, deltas), isBounded: past !== null });
    }
  });
  if (overrun.size === 0) return { state: after, transfers: effects, faults: [] };

  const split = effects.map((effect) => {
    const over = overrun.get(effect.resource);
    if (over === undefined) return { landed: effect, fault: null };
    const past = over.lostOf(effect.delta);
    const landed = eachAmount((ask, lost) => (Object.is(ask, lost) ? 0 : ask - lost), effect.delta, past);
    return { landed: { ...effect, delta: landed } as Effect, fault: isNothing(past) ? null : asFault(effect, past, over.isBounded) };
  });
  const faults = split.flatMap(({ fault }) => fault ?? []);
  return {
    state: after,
    transfers: split.map(({ landed }) => landed).filter(({ delta }) => !isNothing(delta)),
    faults,
  };
}
