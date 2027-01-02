import type { Cause, Caused, Effect, SimulationState, StockKey } from '../../index.js';
import { ledger, type Ledger, type LedgerRow, type PassedHour } from '../../readings/index.js';

/** The engine's stocks the lab tells of by the hour. The bacteria are told by the day, in `days.ts`; the nutrients and hardness in the bed, the wood's tannins, the septic debris and the oxygen owed are told nowhere. */
export const TOLD_STOCKS = [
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
] as const satisfies readonly StockKey[];

export type Stock = (typeof TOLD_STOCKS)[number];

/** The cause of what a hand did, beside the keeper's own. */
export const HAND = 'hand';

/** Who acts on a tank: in an hour all that one of them did is told as one. */
type Actor = 'keeper' | typeof HAND;

/** What an hour is told by: the engine's causes, and those who act. */
export type Told = Exclude<Caused, { cause: 'keeper' }> | { cause: Actor; part?: undefined };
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

const LARGEST_FIRST = (a: Row, b: Row): number => b.amount - a.amount;

type Sides = Record<'feeds' | 'drains', readonly (Row | LedgerRow)[]>;

/** What an actor put in on both sides, less what they took out. */
function netOf({ feeds, drains }: Sides, actor: Actor): number {
  const of = (rows: Sides['feeds']): number => rows.reduce((sum, { cause, amount }) => (cause === actor ? sum + amount : sum), 0);
  return of(feeds) - of(drains);
}

/** The sides with all an actor did in one row, on the side it comes to. */
function told({ feeds, drains }: Sides, actor: Actor, net: number): Pick<HourLedger, 'feeds' | 'drains'> {
  const side = (rows: Sides['feeds'], sign: 1 | -1): Row[] =>
    [...rows.filter(({ cause }) => cause !== actor), ...(sign * net > 0 ? [{ cause: actor, amount: Math.abs(net) }] : [])].map((row) => row as Row).sort(LARGEST_FIRST);
  return { feeds: side(feeds, 1), drains: side(drains, -1) };
}

const mapStocks = <T>(value: (stock: Stock) => T): Record<Stock, T> => Object.fromEntries(TOLD_STOCKS.map((stock) => [stock, value(stock)])) as Record<Stock, T>;

export const hourOf = (passed: PassedHour): LastHour => ({
  tick: passed.after.tick,
  ledgers: mapStocks((stock) => {
    const read = ledger(stock, passed);
    return { ...read, ...told(read, 'keeper', netOf(read, 'keeper')) };
  }),
});

/** Whether a cause moved anything in the hour; nothing did in a tank no hour has passed over. */
export const didWork = (hour: LastHour | null, cause: ToldCause): boolean =>
  hour !== null && Object.values(hour.ledgers).some(({ feeds, drains }) => [...feeds, ...drains].some((row) => row.cause === cause));

/** The hour with what a hand then did to the tank it left, so that it ends on the tank as it stands. */
export const handedOn = (hour: LastHour, after: SimulationState, transfers: readonly Effect[]): LastHour => ({
  ...hour,
  ledgers: mapStocks((stock) => {
    const was = hour.ledgers[stock];
    const act = ledger(stock, { before: after, transfers, after });
    return { ...was, after: act.after, ...told(was, HAND, netOf(was, HAND) + netOf(act, 'keeper')) };
  }),
});
