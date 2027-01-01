import type { SimulationState } from '../../index.js';
import { KEEPER_HOUR, SAMPLE_HOUR, doChore, lastDue, type Chore, type Keeper } from '../../keeper/index.js';
import { ledger, type LedgerStock, type PassedHour } from '../../readings/index.js';
import { DAY } from '../figures.js';
import type { HandId } from '../terms.js';
import { HAND, STOCKS, actAsHour, causeOf, type CauseName, type Stock } from './hour.js';
import { MOVED_DAYS, SAMPLE_EVERY } from './sampling.js';

/** The bacteria as they are read, each the sum of what the engine keeps by where it lives. */
const BACTERIA = {
  nitrosomonas: ['surfaceNitrosomonas', 'bedNitrosomonas', 'mediaNitrosomonas'],
  comammox: ['surfaceComammox', 'bedComammox', 'mediaComammox'],
  mediaAob: ['mediaNitrosomonas', 'mediaComammox'],
  nob: ['surfaceNob', 'bedNob', 'mediaNob'],
  mediaNob: ['mediaNob'],
} as const satisfies Record<string, readonly LedgerStock[]>;

export type Bacteria = keyof typeof BACTERIA;

/** Everything a step is totalled for. */
export type Tallied = Stock | Bacteria;

const LEDGERS_OF: Record<Tallied, readonly LedgerStock[]> = { ...(Object.fromEntries(STOCKS.map((stock) => [stock, [stock]])) as unknown as Record<Stock, readonly [Stock]>), ...BACTERIA };

export const TALLIED = Object.keys(LEDGERS_OF) as Tallied[];
const LEDGERS = [...new Set(Object.values(LEDGERS_OF).flat())];

/** Something done to a tank, by whoever did it. */
export type DeedName = `keeper/${Chore['type']}` | `${typeof HAND}/${HandId}`;

/** What a step is totalled by. */
export type Entered = CauseName | DeedName;

/** Amounts by cause and part, a column of steps each, in the engine's unit and never under 0. */
export type Causes = Partial<Record<Entered, number[]>>;

export const columnsOf = (causes: Causes): [Entered, number[]][] => Object.entries(causes) as [Entered, number[]][];

/**
 * What fed and drained every stock over the last days, step by step, oldest
 * first. A step runs from one sample of the history to the next, so what came
 * less what went in it is what the reading moved by.
 */
export interface Days {
  /** The tick each ended at. The last may still be going. */
  ticks: number[];
  moved: Record<Tallied, { feeds: Causes; drains: Causes }>;
}

export const noDays = (): Days => ({ ticks: [], moved: Object.fromEntries(TALLIED.map((of) => [of, { feeds: {}, drains: {} }])) as Days['moved'] });

/** The steps shown, and the one still going. */
const KEPT_STEPS = (MOVED_DAYS * DAY) / SAMPLE_EVERY + 1;

/** Which step the hour that ends at a tick is in. */
const stepOf = (tick: number): number => Math.ceil((tick - SAMPLE_HOUR) / SAMPLE_EVERY);

/** The tick the step an hour is in began at: a sample's. */
export const stepBegan = (tick: number): number => (stepOf(tick) - 1) * SAMPLE_EVERY + SAMPLE_HOUR;

const SIDES = ['feeds', 'drains'] as const;

/** Digits a step's total is kept to: it is only ever added up and drawn. */
const DIGITS = 5;

const kept = (amount: number): number => Number(amount.toPrecision(DIGITS));

function openStep({ ticks, moved }: Days, tick: number): void {
  const last = ticks.at(-1);
  if (last !== undefined && stepOf(last) === stepOf(tick)) {
    ticks[ticks.length - 1] = tick;
    return;
  }
  ticks.push(tick);
  for (const sides of Object.values(moved)) for (const side of SIDES) for (const column of Object.values(sides[side])) column.push(0);
}

/** What moved each stock, a drain's amount under 0. */
type Moved = Map<LedgerStock, { name: Entered; amount: number }[]>;

const ledgersOf = (passed: PassedHour): Moved =>
  new Map(
    LEDGERS.map((stock) => {
      const { feeds, drains } = ledger(stock, passed);
      return [stock, [...feeds.map((row) => ({ name: causeOf(row), amount: row.amount })), ...drains.map((row) => ({ name: causeOf(row), amount: -row.amount }))]];
    })
  );

/** What one thing done to a tank moved, under the name it goes by. */
function doneBetween(before: SimulationState, after: SimulationState, name: Entered): Moved {
  const done = ledgersOf(actAsHour(before, after));
  return new Map([...done].map(([stock, rows]) => [stock, rows.map(({ amount }) => ({ name, amount }))]));
}

/** Enters what was moved into the step going on. What passed between the places of one stock comes to nothing. */
function enter({ ticks, moved: totals }: Days, moved: Moved): void {
  for (const of of TALLIED) {
    const signed = new Map<Entered, number>();
    for (const stock of LEDGERS_OF[of]) {
      for (const { name, amount } of moved.get(stock)!) signed.set(name, (signed.get(name) ?? 0) + amount);
    }
    for (const [name, amount] of signed) {
      if (amount === 0) continue;
      const column = (totals[of][amount > 0 ? 'feeds' : 'drains'][name] ??= ticks.map(() => 0));
      column[ticks.length - 1]! += Math.abs(amount);
    }
  }
}

/** The keeper's visit before an hour, chore by chore as `openKeeper` does them. */
function* visit({ before, opened }: PassedHour, { schedule, hour = KEEPER_HOUR }: Keeper): Generator<Moved> {
  let at = before;
  for (const entry of schedule) {
    if (lastDue(entry, before.tick, hour) !== before.tick) continue;
    const { state } = doChore(at, entry.action);
    if (state !== at) yield doneBetween(at, state, `keeper/${entry.action.type}`);
    at = state;
  }
  yield doneBetween(at, opened, 'keeper');
}

/** Totals an hour into the steps of a run, each chore of its keeper's under its own name. */
export function tallyInto(days: Days, passed: PassedHour, keeper: Keeper): void {
  openStep(days, passed.after.tick);
  if (passed.opened !== passed.before) for (const done of visit(passed, keeper)) enter(days, done);
  enter(days, ledgersOf({ ...passed, before: passed.opened }));
}

const eachSide = (make: (of: Tallied, side: (typeof SIDES)[number]) => Causes): Days['moved'] =>
  Object.fromEntries(TALLIED.map((of) => [of, { feeds: make(of, 'feeds'), drains: make(of, 'drains') }])) as Days['moved'];

const zeros = (length: number): number[] => Array.from({ length }, () => 0);

/** The last of a record's steps with those lived since. The step they meet in is one. */
export function joinDays(earlier: Days, later: Days): Days {
  const [end, start] = [earlier.ticks.at(-1), later.ticks[0]];
  if (start === undefined) return earlier;
  const meet = end !== undefined && stepOf(end) === stepOf(start) ? 1 : 0;
  const before = earlier.ticks.length - meet;
  const ticks = [...earlier.ticks.slice(0, before), ...later.ticks];
  const from = Math.max(0, ticks.length - KEPT_STEPS);
  const joined = (a: number[], b: number[]): number[] => {
    const column = [...a.slice(0, before), ...b];
    if (meet) column[before] = kept(column[before]! + a[before]!);
    return column.slice(from);
  };
  return {
    ticks: ticks.slice(from),
    moved: eachSide((of, side) => {
      const [a, b] = [earlier.moved[of][side], later.moved[of][side]];
      const names = [...new Set([...columnsOf(a), ...columnsOf(b)].map(([name]) => name))];
      const columns = names.map((name) => [name, joined(a[name] ?? zeros(earlier.ticks.length), b[name] ?? zeros(later.ticks.length))] as const);
      return Object.fromEntries(columns.filter(([, column]) => column.some((amount) => amount !== 0)));
    }),
  };
}

/** The record with what a hand did to the tank it ends on, in the step it ends with. */
export function handedDays(days: Days, before: SimulationState, after: SimulationState, hand: HandId): Days {
  const act = noDays();
  openStep(act, before.tick);
  enter(act, doneBetween(before, after, `${HAND}/${hand}`));
  return joinDays(days, roundedDays(act));
}

/** A record as it is kept. */
export const roundedDays = (days: Days): Days => ({ ...days, moved: eachSide((of, side) => Object.fromEntries(Object.entries(days.moved[of][side]).map(([name, column]) => [name, column.map(kept)]))) });
