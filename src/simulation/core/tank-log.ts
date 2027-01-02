/** The log a tank keeps of itself: how much of it, and the one place an hour's lines or an act's are added to it. */

import { produce } from 'immer';
import type { StockKey } from '../resources/index.js';
import type { SimulationState } from '../state.js';
import type { Caused } from './causes.js';
import { faultText, type Fault } from './effects.js';
import { createLog, type LogEntry } from './logging.js';

/** Lines a new tank keeps. */
// A stocked tank under its keeper writes 2 to 8 lines a day, so its last month
// or more; one dosed and trimmed daily writes 17, and keeps its last two weeks.
// At 110 to 180 bytes a line it weighs no more than the rest of a stocked tank.
export const DEFAULT_LOG_LIMIT = 200;

/** A fault as the log carries it: one line for as long as it comes back every hour. */
export type FaultTold = Caused & {
  event: 'fault';
  resource: StockKey;
  /** How many hours it has come in, the first at the line's own tick. */
  hours: number;
  /** The tick of the latest. */
  last: number;
};

type Kind = Pick<Fault, 'resource' | 'cause' | 'part'>;
const isSame = (a: Kind, b: Kind): boolean => a.resource === b.resource && a.cause === b.cause && a.part === b.part;

const faultLine = (tick: number, fault: Fault): LogEntry => {
  const { resource, cause, part } = fault;
  return createLog(tick, cause, 'error', faultText(fault), { event: 'fault', resource, cause, ...(part && { part }), hours: 1, last: tick } as FaultTold);
};

/**
 * The tank an hour or an act left, closed on its log: the lines it wrote since
 * `before` handed back, and as many of the latest kept as the tank's limit says.
 * A fault that came the hour before too is told on the line it has.
 */
export function closeLog(before: SimulationState, after: SimulationState, faults: readonly Fault[]): { state: SimulationState; logs: readonly LogEntry[] } {
  const written = after.logs.slice(before.logs.length);
  if (written.length === 0 && faults.length === 0) return { state: after, logs: written };

  const { tick, logLimit } = after;
  const goesOn = (entry: LogEntry): entry is LogEntry & FaultTold =>
    entry.event === 'fault' && entry.last >= tick - 1 && faults.some((fault) => isSame(fault, entry));
  const stood = before.logs.map((entry) => (goesOn(entry) ? { ...entry, hours: entry.hours + tick - entry.last, last: tick } : entry));
  const told = before.logs.filter(goesOn);
  const fresh = faults.filter((fault, i) => !told.some((entry) => isSame(entry, fault)) && faults.findIndex((each) => isSame(each, fault)) === i);

  const logs = [...written, ...fresh.map((fault) => faultLine(tick, fault))];
  const all = [...stood, ...logs];
  const kept = logLimit === null ? all : all.slice(Math.max(0, all.length - logLimit));
  return { state: produce(after, (draft) => void (draft.logs = kept)), logs };
}
