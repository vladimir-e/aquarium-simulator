import type { Cause, Caused, SimulationState } from '../../index.js';
import { ledger, type Ledger, type LedgerRow, type LedgerStock, type PassedHour } from '../../readings/index.js';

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

/** The cause of what a hand did, beside the keeper's own. */
export const HAND = 'hand';

/** What an hour is told by: the engine's causes, and a hand. */
export type Told = Caused | { cause: typeof HAND; part?: undefined };
export type ToldCause = Told['cause'];

type InFull<T extends Told> = T extends { cause: infer C extends Cause; part: infer P extends string } ? `${C}/${P}` : T['cause'];

/** A cause told in full, with its part where it has one. */
export type CauseName = InFull<Told>;

export const causeOf = ({ cause, part }: Told): CauseName => (part ? `${cause}/${part}` : cause) as CauseName;

export function toldOf(name: CauseName): Told {
  const [cause, part] = name.split('/');
  return { cause, part } as Told;
}

export type Row = Told & Pick<LedgerRow, 'amount'>;

export interface HourLedger extends Omit<Ledger, 'feeds' | 'drains'> {
  feeds: Row[];
  drains: Row[];
}

/** The hour a tank last went through, by what it moved. A tank has one, and the next takes its place. */
export interface LastHour {
  /** The tick it ended at. */
  tick: number;
  ledgers: Record<Stock, HourLedger>;
}

const ledgersOf = (passed: PassedHour): LastHour['ledgers'] => Object.fromEntries(STOCKS.map((stock) => [stock, ledger(stock, passed)])) as LastHour['ledgers'];

export const hourOf = (passed: PassedHour): LastHour => ({ tick: passed.after.tick, ledgers: ledgersOf(passed) });

/** What was done to a tank between two hours, told as an hour in which nothing else happened. */
export function actAsHour(before: SimulationState, after: SimulationState): PassedHour {
  const { nutrients } = before.equipment.substrate;
  return { before, opened: after, transfers: [], bed: { met: nutrients, left: nutrients }, after };
}

const signed = ({ feeds, drains }: HourLedger, cause: ToldCause): number => {
  const amount = (rows: Row[]): number => rows.find((row) => row.cause === cause)?.amount ?? 0;
  return amount(feeds) - amount(drains);
};

/** The hour with what a hand then did to the tank it left, so that it ends on the tank as it stands. */
export function handedOn(hour: LastHour, before: SimulationState, after: SimulationState): LastHour {
  const acts = ledgersOf(actAsHour(before, after));
  const joined = STOCKS.map((stock): [Stock, HourLedger] => {
    const [was, act] = [hour.ledgers[stock], acts[stock]];
    const amount = signed(was, HAND) + signed(act, 'keeper');
    const byHand: Row = { cause: HAND, amount: Math.abs(amount) };
    const side = (rows: Row[], sign: 1 | -1): Row[] =>
      [...rows.filter(({ cause }) => cause !== HAND), ...(sign * amount > 0 ? [byHand] : [])].sort((a, b) => b.amount - a.amount);
    return [stock, { ...was, after: act.after, feeds: side(was.feeds, 1), drains: side(was.drains, -1) }];
  });
  return { ...hour, ledgers: Object.fromEntries(joined) as LastHour['ledgers'] };
}
