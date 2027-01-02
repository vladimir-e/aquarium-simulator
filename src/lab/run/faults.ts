import { isSameFault, type Fault, type StockKey } from '../../index.js';
import { DAY } from '../figures.js';
import { HAND, type Told } from './hour.js';

/** What the simulation could not book on a tank: one for all of a kind, over the last hours on end that it came in. */
export interface SeenFault {
  told: Told;
  stock: StockKey;
  /** The bound it was asked past; null where it was asked for no finite amount. */
  bound: Fault['bound'];
  /** How much found no place at its latest, in the stock's own unit and never under 0. Nought for matter short of its content and not of its weight, and where there is no amount to tell. */
  past: number;
  /** The ticks it came at from first to last, every one between them among them. */
  since: number;
  last: number;
  /** Hours it came in while the tank was run ahead, until that is dismissed. */
  ahead: number;
}

const weightOf = ({ past }: Fault): number => Math.abs(typeof past === 'number' ? past : past.grams);

const kindOf = (fault: Fault, byHand: boolean): Pick<SeenFault, 'told' | 'stock' | 'bound'> => {
  const { resource: stock, cause, part, bound } = fault;
  const told = (cause === 'keeper' ? { cause: byHand ? HAND : cause } : { cause, ...(part && { part }) }) as Told;
  return { told, stock, bound };
};

type Kind = Pick<SeenFault, 'told' | 'stock' | 'bound'>;

const isSame = (...kinds: [Kind, Kind]): boolean => {
  const [a, b] = kinds.map(({ told: { cause, part }, stock: resource, bound }) => ({ cause, part, resource, bound }));
  return isSameFault(a!, b!);
};

/**
 * The faults a tank stands with at `now`, those of its record and the newer ones
 * in the order they came, each at its tick or else now. One goes once a whole
 * day has passed without it: much in a tank is done once a day, and comes back.
 * One that came while the tank was run ahead went by unseen, and stays until it
 * is dismissed.
 */
export function seenBy(now: number, record: readonly SeenFault[], faults: readonly (Fault & { tick?: number })[], { byHand = false, isAhead = false } = {}): SeenFault[] {
  const seen = record.map((each) => ({ ...each }));
  for (const fault of faults) {
    const { tick = now } = fault;
    const kind = kindOf(fault, byHand);
    const past = kind.bound === null ? 0 : weightOf(fault);
    const known = seen.find((each) => isSame(kind, each));
    if (!known) seen.push({ ...kind, past, since: tick, last: tick, ahead: Number(isAhead) });
    else if (known.last === tick) known.past += past;
    else Object.assign(known, { past, last: tick, ahead: known.ahead + Number(isAhead), ...(known.last !== tick - 1 && { since: tick }) });
  }
  return seen.filter(({ last, ahead }) => last > now - DAY || ahead > 0);
}

/** Whether it came while the tank was run ahead, and no longer does: what there is to dismiss. */
export const isOver = ({ last, ahead }: SeenFault, now: number): boolean => ahead > 0 && last < now;

/** The faults left once the reader has seen what came of running ahead. */
export const dismissed = (now: number, faults: readonly SeenFault[]): SeenFault[] => faults.filter((fault) => !isOver(fault, now)).map((fault) => ({ ...fault, ahead: 0 }));
