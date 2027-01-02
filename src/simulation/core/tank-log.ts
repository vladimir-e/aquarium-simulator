/** The log a tank keeps of itself: how much of it, and the one place an hour's lines or an act's are put on it. */

import { produce } from 'immer';
import type { Caused } from './causes.js';
import { faultText, type Acted, type Fault } from './effects.js';
import { createLog, type LogEntry } from './logging.js';

/** Lines a new tank keeps. */
// A stocked tank under its keeper writes 2 to 8 lines a day, so at least its
// last three weeks; one dosed and trimmed daily writes 17, and keeps 11 days.
// At 110 to 180 bytes a line that is some 20 to 40 KB of a save: up to five times
// the rest of a lightly stocked tank, and about three quarters of the rest of a full one.
export const DEFAULT_LOG_LIMIT = 200;

type FaultKind = Caused & Pick<Fault, 'resource' | 'bound'>;

/** A fault latched for as long as it comes back every hour, so that it is told once. */
export type StandingFault = FaultKind & {
  /** The tick it first came at, and the tick of the latest. */
  since: number;
  last: number;
};

/** A fault as the log carries it: one line, at the tick it first came, for as long as it comes back every hour. */
export type FaultTold = FaultKind & {
  event: 'fault';
  /** How many hours it has come in. */
  hours: number;
  /** The tick of the latest. */
  last: number;
};

/** What a fault is told apart by: the stock, what asked, and the bound it went past. A host may ask under causes of its own. */
type ToldApart<C extends string> = Pick<Fault, 'resource' | 'bound'> & { cause: C; part?: string | undefined };

export const isSameFault = <C extends string>(a: ToldApart<C>, b: ToldApart<C>): boolean =>
  a.resource === b.resource && a.cause === b.cause && a.part === b.part && a.bound === b.bound;

const kindOf = (fault: Fault): FaultKind => {
  const { resource, cause, part, bound } = fault;
  return { resource, cause, ...(part && { part }), bound } as FaultKind;
};

const toldOf = ({ since, last, ...kind }: StandingFault): FaultTold => ({ event: 'fault', ...kind, hours: last - since + 1, last });

/**
 * An hour or an act closed on the tank's log: its lines put there, its faults'
 * after them, and as many of the latest kept as the tank's limit says. They are
 * all handed back. A fault that came the hour before too writes none: the line it
 * has is brought up to date, if the log still holds it. Nothing to write is the
 * tank as it was.
 */
export function closeLog<A extends Acted>(acted: A): A {
  const { state, faults } = acted;
  const { tick, logLimit } = state;
  const stands = ({ last }: StandingFault): boolean => last >= tick - 1;
  if (acted.logs.length === 0 && faults.length === 0 && state.standingFaults.every(stands)) return acted;

  const standing = state.standingFaults.filter(stands).map((fault) => ({ ...fault }));
  const fresh: LogEntry[] = [];
  for (const fault of faults) {
    const kind = kindOf(fault);
    const known = standing.find((each) => isSameFault(each, kind));
    if (known) known.last = tick;
    else {
      const latched = { ...kind, since: tick, last: tick };
      standing.push(latched);
      fresh.push(createLog(tick, fault.cause, 'error', faultText(fault), toldOf(latched)));
    }
  }

  const stood = state.logs.map((entry) => {
    const latched = entry.event === 'fault' && standing.find((each) => each.since === entry.tick && isSameFault(each, entry));
    return latched ? { ...entry, ...toldOf(latched) } : entry;
  });
  const logs = [...acted.logs, ...fresh];
  const all = [...stood, ...logs];
  const kept = logLimit === null ? all : all.slice(Math.max(0, all.length - logLimit));
  return { ...acted, state: produce(state, (draft) => void Object.assign(draft, { logs: kept, standingFaults: standing })), logs };
}
