/**
 * What the groups that share an hour have in common: the flora, the livestock
 * and the microbes each `open` on the tank, `respond` to the levels the hour
 * might settle at as often as the balance asks, and `close` on the response it
 * accepted.
 */

import type { Conditions } from './tank/conditions.js';
import type { Acted, Effect } from './core/effects.js';
import type { LogEntry } from './core/logging.js';
import type { SimulationState } from './state.js';

/** A tank on its way through the hour, with the hour's books and its lines for the log. */
export interface Booked extends Acted {
  /** What moves a gas, waiting for the air to answer all of it together. */
  held: Effect[];
}

/** One gas's hour under the air, mg/L. */
export interface GasHour {
  /** Where the hour ends with nothing more touching the gas. */
  untouched: number;
  /** Share of what a steady source puts in over the hour that is still there at its end. */
  kept: number;
}

/** CO₂'s hour under the air, in water of an alkalinity: `source` is what it already has coming, mg/L over the hour. */
export interface CarbonHour {
  rate: number;
  level: number;
  saturation: number;
  dkh: number;
  source: number;
}

/** Each gas's hour under the air, on the water it opens on. */
export interface GasHours {
  oxygen: GasHour;
  co2: Omit<CarbonHour, 'source'>;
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
  Closed extends { state: SimulationState; effects: Effect[]; logs: LogEntry[] },
  L extends Levels = Levels,
> {
  /** All of its hour that does not turn on the fast levels. */
  open: (opened: Opened) => Ready;
  /** What it would do at these levels, and the transfers that is. It moves nothing, so the balance runs it as often as it needs. */
  respond: (ready: Ready, levels: L) => Response;
  /** Its organisms' own state moved on in the tank the accepted response has landed in, what that leaves, no gas among it, and its lines for the log. */
  close: (tank: SimulationState, ready: Ready, response: Response) => Closed;
}
