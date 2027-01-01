import type { Effect, StockKey } from '../../index.js';
import { KEEPER_HOUR, SAMPLE_HOUR, doChore, lastDue, type Chore, type Keeper } from '../../keeper/index.js';
import type { PassedHour } from '../../readings/index.js';
import { DAY } from '../figures.js';
import type { HandId } from '../terms.js';
import { HAND, TOLD_STOCKS, causeOf, type Told, type CauseName, type Stock } from './hour.js';
import { MOVED_DAYS, SAMPLE_EVERY } from './sampling.js';

/** The bacteria as they are read, each the sum of what the engine keeps by where it lives. */
const BACTERIA = {
  nitrosomonas: ['surfaceNitrosomonas', 'bedNitrosomonas', 'mediaNitrosomonas'],
  comammox: ['surfaceComammox', 'bedComammox', 'mediaComammox'],
  mediaAob: ['mediaNitrosomonas', 'mediaComammox'],
  nob: ['surfaceNob', 'bedNob', 'mediaNob'],
  mediaNob: ['mediaNob'],
} as const satisfies Record<string, readonly StockKey[]>;

export type Bacteria = keyof typeof BACTERIA;

/** Everything a step is totalled for. */
export type Tallied = Stock | Bacteria;

const LEDGERS_OF: Record<Tallied, readonly StockKey[]> = { ...(Object.fromEntries(TOLD_STOCKS.map((stock) => [stock, [stock]])) as unknown as Record<Stock, readonly [Stock]>), ...BACTERIA };

export const TALLIED = Object.keys(LEDGERS_OF) as Tallied[];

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

/** What was moved of each stock under each name, what left it under 0. */
type Moved = Map<StockKey, Map<Entered, number>>;

const add = <K>(into: Map<K, number>, key: K, amount: number): void => void into.set(key, (into.get(key) ?? 0) + amount);

function movedBy(transfers: readonly Effect[], nameOf: (transfer: Effect) => Entered): Moved {
  const moved: Moved = new Map();
  for (const transfer of transfers) {
    const { resource, delta } = transfer;
    const names = moved.get(resource) ?? new Map<Entered, number>();
    add(names, nameOf(transfer), typeof delta === 'number' ? delta : delta.grams);
    moved.set(resource, names);
  }
  return moved;
}

/** Enters what was moved into the step going on. What passed between the places of one stock comes to nothing. */
function enter({ ticks, moved: totals }: Days, moved: Moved): void {
  for (const of of TALLIED) {
    const signed = new Map<Entered, number>();
    for (const stock of LEDGERS_OF[of]) for (const [name, amount] of moved.get(stock) ?? []) add(signed, name, amount);
    for (const [name, amount] of signed) {
      if (amount === 0) continue;
      const column = (totals[of][amount > 0 ? 'feeds' : 'drains'][name] ??= ticks.map(() => 0));
      column[ticks.length - 1]! += Math.abs(amount);
    }
  }
}

/** The keeper's visit before an hour, chore by chore as `openKeeper` does them: one chore may be several of the engine's acts, and goes by its own name. */
function* visit(before: PassedHour['before'], { schedule, hour = KEEPER_HOUR }: Keeper): Generator<Moved> {
  let at = before;
  for (const entry of schedule) {
    if (lastDue(entry, before.tick, hour) !== before.tick) continue;
    const { state, transfers } = doChore(at, entry.action);
    yield movedBy(transfers, () => `keeper/${entry.action.type}`);
    at = state;
  }
}

/** Totals an hour into the steps of a run, each chore of its keeper's under its own name. */
export function tallyInto(days: Days, { before, opened, transfers, after }: PassedHour, keeper: Keeper): void {
  openStep(days, after.tick);
  if (opened !== before) for (const done of visit(before, keeper)) enter(days, done);
  enter(days, movedBy(transfers.filter(({ cause }) => cause !== 'keeper'), (transfer) => causeOf(transfer as Told)));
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
export function handedDays(days: Days, tick: number, transfers: readonly Effect[], hand: HandId): Days {
  const act = noDays();
  openStep(act, tick);
  enter(act, movedBy(transfers, () => `${HAND}/${hand}`));
  return joinDays(days, roundedDays(act));
}

/** A record as it is kept. */
export const roundedDays = (days: Days): Days => ({ ...days, moved: eachSide((of, side) => Object.fromEntries(Object.entries(days.moved[of][side]).map(([name, column]) => [name, column.map(kept)]))) });
