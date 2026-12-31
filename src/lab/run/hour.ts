import { DEFAULT_CONFIG, type SimulationState } from '../../index.js';
import { openKeeper, type Keeper } from '../../keeper/index.js';
import { ledger, passHour, type Ledger, type LedgerRow, type LedgerStock, type PassedHour } from '../../readings/index.js';

/** Every stock with a ledger but the bacteria, which grow by the day. */
export const STOCKS = [
  'temperature',
  'water',
  'oxygen',
  'co2',
  'ammonia',
  'nitrite',
  'nitrate',
  'phosphate',
  'potassium',
  'iron',
  'kh',
  'gh',
  'food',
  'waste',
  'carrion',
  'mulm',
  'debris',
] as const satisfies readonly LedgerStock[];

export type Stock = (typeof STOCKS)[number];

/** The hour a tank last went through, by what it moved. A tank has one, and the next takes its place. */
export interface LastHour {
  /** The tick it ended at. */
  tick: number;
  ledgers: Record<Stock, Ledger>;
}

const ledgersOf = (passed: PassedHour): LastHour['ledgers'] => Object.fromEntries(STOCKS.map((stock) => [stock, ledger(stock, passed)])) as LastHour['ledgers'];

export const hourOf = (passed: PassedHour): LastHour => ({ tick: passed.after.tick, ledgers: ledgersOf(passed) });

/** The hour that opens from a tank, its keeper seeing to it first. */
export const hourFrom = (state: SimulationState, keeper: Keeper): LastHour => hourOf(passHour(state, DEFAULT_CONFIG, openKeeper(state, keeper, DEFAULT_CONFIG)));

/** The cause of what a hand did, beside the keeper's own. */
export const HAND = 'hand';

const signed = ({ feeds, drains }: Pick<Ledger, 'feeds' | 'drains'>, cause: string): number => {
  const amount = (rows: LedgerRow[]): number => rows.find((row) => row.cause === cause)?.amount ?? 0;
  return amount(feeds) - amount(drains);
};

/** The hour with what a hand then did to the tank it left, so that it ends on the tank as it stands. */
export function handedOn(hour: LastHour, before: SimulationState, after: SimulationState): LastHour {
  const { nutrients } = before.equipment.substrate;
  const acts = ledgersOf({ before, opened: after, transfers: [], bed: { met: nutrients, left: nutrients }, after });
  const joined = STOCKS.map((stock): [Stock, Ledger] => {
    const [was, act] = [hour.ledgers[stock], acts[stock]];
    const amount = signed(was, HAND) + signed(act, 'keeper');
    const side = (rows: LedgerRow[], sign: 1 | -1): LedgerRow[] =>
      [...rows.filter(({ cause }) => cause !== HAND), ...(sign * amount > 0 ? [{ cause: HAND, amount: Math.abs(amount) }] : [])].sort((a, b) => b.amount - a.amount);
    return [stock, { ...was, after: act.after, feeds: side(was.feeds, 1), drains: side(was.drains, -1) }];
  });
  return { ...hour, ledgers: Object.fromEntries(joined) as LastHour['ledgers'] };
}
