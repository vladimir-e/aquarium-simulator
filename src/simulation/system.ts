/**
 * What the groups that share an hour have in common: the flora, the livestock
 * and the microbes each `open` on the tank, `respond` to the levels the hour
 * might settle at as often as the balance asks, and `close` on the response it
 * accepted.
 */

import type { Conditions } from './conditions.js';
import type { Effect } from './core/effects.js';
import type { SimulationState } from './state.js';
import type { GasHours } from './systems/gas-exchange.js';

/** A tank on its way through the hour, with the hour's books. */
export interface Booked {
  state: SimulationState;
  /** What moves a gas, waiting for the air to answer all of it together. */
  held: Effect[];
  /** Every effect applied so far, in the order it was. */
  transfers: Effect[];
}

/** An hour opened. */
export interface Opened {
  /** The tank it runs in. */
  tank: Booked;
  /** What stands for the whole of it. */
  conditions: Conditions;
  /** Each gas's hour under the air, on the water the hour opened on. */
  air: GasHours;
}

/** The stocks that turn over within the hour, as they stand at one trial of its balance. */
export interface Levels {
  /** Dissolved O₂, mg/L. */
  oxygen: number;
}

/** One group through the hour. Everything it hands from one step to the next is plain data, in what the step returns. */
export interface System<
  Ready,
  Response extends { effects: Effect[] },
  Closed extends { state: SimulationState; effects: Effect[] },
  L extends Levels = Levels,
> {
  /** All of its hour that does not turn on the fast levels. */
  open: (opened: Opened) => Ready;
  /** What it would do at these levels, and the transfers that is. It moves nothing, so the balance runs it as often as it needs. */
  respond: (ready: Ready, levels: L) => Response;
  /** Its organisms' own state moved on in the tank the accepted response has landed in, and what that leaves, no gas among it. */
  close: (tank: SimulationState, ready: Ready, response: Response) => Closed;
}
