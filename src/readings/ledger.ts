import {
  STOCKS,
  runHour,
  stockHeld,
  unmoved,
  type Acted,
  type Caused,
  type Effect,
  type Fault,
  type LogEntry,
  type StockKey,
  type SimulationState,
} from '../simulation/index.js';

/** An hour a tank went through, and what moved in it. */
export interface PassedHour {
  before: SimulationState;
  /** The tank the hour ran on, where it was acted on first. */
  opened: SimulationState;
  /** Every move from `before` to `after`: what was done to the tank first, then the hour's own. */
  transfers: readonly Effect[];
  /** What of them had a stock past its bound, and did not land. */
  faults: readonly Fault[];
  /** What all of it wrote on the log, in the same order. */
  logs: readonly LogEntry[];
  after: SimulationState;
}

/** What one cause moved: its transfers, netted. */
export type LedgerRow = Caused & {
  /** In the stock's unit, over 0 on either side. */
  amount: number;
};

/** One stock's hour: `feeds` less `drains`, with what is `unaccounted`, is `after` less `before`. */
export interface Ledger {
  stock: StockKey;
  unit: string;
  before: number;
  after: number;
  /** Largest first. */
  feeds: LedgerRow[];
  drains: LedgerRow[];
  /** Signed: what the stock moved by that no row names, no more than rounding. */
  unaccounted: number;
}

const held = (state: SimulationState, stock: StockKey): number => {
  const amount = stockHeld(state, stock);
  return typeof amount === 'number' ? amount : amount.grams;
};

/** What fed one stock over an hour and what drained it, by cause. */
export function ledger(stock: StockKey, { before, transfers, after }: Omit<PassedHour, 'opened' | 'faults' | 'logs'>): Ledger {
  const rows = new Map<string, LedgerRow>();
  const enter = (amount: number, { cause, part }: Caused): void => {
    if (amount === 0) return;
    const key = `${cause}/${part ?? ''}`;
    const row = rows.get(key);
    if (row) row.amount += amount;
    else rows.set(key, { cause, ...(part && { part }), amount } as LedgerRow);
  };

  const [start, end] = [held(before, stock), held(after, stock)];
  let moved = 0;
  for (const transfer of transfers) {
    if (transfer.resource !== stock) continue;
    const amount = typeof transfer.delta === 'number' ? transfer.delta : transfer.delta.grams;
    moved += amount;
    enter(amount, transfer);
  }

  const side = (sign: 1 | -1): LedgerRow[] =>
    [...rows.values()]
      .filter(({ amount }) => sign * amount > 0)
      .map((row) => ({ ...row, amount: Math.abs(row.amount) }))
      .sort((a, b) => b.amount - a.amount);
  return {
    stock,
    unit: STOCKS[stock].unit,
    before: start,
    after: end,
    feeds: side(1),
    drains: side(-1),
    unaccounted: end - start - moved,
  };
}

/** Whatever is done to a tank before an hour runs. */
export type BeforeHour = (state: SimulationState) => Acted;

/** One tick of a tank, `beforeHour` done to it first, with what moved. */
export function passHour(before: SimulationState, beforeHour: BeforeHour = unmoved): PassedHour {
  const done = beforeHour(before);
  const { transfers, faults, logs, end } = runHour(done.state);
  return {
    before,
    opened: done.state,
    transfers: [...done.transfers, ...transfers],
    faults: [...done.faults, ...faults],
    logs: [...done.logs, ...logs],
    after: end,
  };
}
