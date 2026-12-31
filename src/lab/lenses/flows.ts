import type { LedgerRow } from '../../readings/index.js';
import type { GaugeId } from '../bands/gauges.js';
import type { LastHour, Stock } from '../run/hour.js';
import { causeOf, sayCause } from './causes.js';
import type { FlowSpec, Lens, FlowSide } from './lenses.js';

/** One ribbon: what the ledgers' rows it gathers come to, in the stock's own unit. */
export interface Flow {
  spec: FlowSpec;
  amount: number;
}

/** What moved a vessel's stock on one side beside the flows drawn: told, and nowhere on the tank. */
export interface Rest {
  vessel: GaugeId;
  stock: Stock;
  side: FlowSide;
  amount: number;
  /** Largest first, in a reader's words. */
  causes: string[];
}

export interface HourFlows {
  flows: Flow[];
  rest: Rest[];
}

/** Under this share of a side a flow is folded into the rest of it. */
const LEAST_SHARE = 0.1;

const sum = (rows: readonly LedgerRow[]): number => rows.reduce((total, { amount }) => total + amount, 0);

/** What of one side of a ledger a flow gathers. */
const gathers = ({ of }: FlowSpec, row: LedgerRow): boolean => of.includes(row.cause) || of.includes(causeOf(row));

export const touches = (spec: FlowSpec, stock: Stock, side: FlowSide): boolean =>
  (spec.stock === stock && spec.side === side) || (spec.also?.stock === stock && spec.also.side === side);

const amountOf = (spec: FlowSpec, rows: readonly LedgerRow[]): number => sum(rows.filter((row) => gathers(spec, row)));

/** What a flow moved in an hour, whichever of its two stocks it is asked about: the figure on its ribbon. */
export const flowIn = (spec: FlowSpec, { ledgers }: LastHour): Flow => ({ spec, amount: amountOf(spec, ledgers[spec.stock][spec.side]) });

export function flowsOf({ vessels, flows, most }: Pick<Lens, 'vessels' | 'flows' | 'most'>, hour: LastHour): HourFlows {
  const { ledgers } = hour;
  const sides = vessels.flatMap(({ id, stock }) => (stock ? (['feeds', 'drains'] as const).map((side) => ({ vessel: id, stock, side, rows: ledgers[stock][side] })) : []));
  const drawn = new Set<FlowSpec>();
  for (const { stock, side, rows } of sides) {
    flows
      .filter((spec) => !spec.isQuiet && touches(spec, stock, side))
      .map((spec) => ({ spec, amount: amountOf(spec, rows) }))
      .filter(({ amount }) => amount > 0 && amount >= LEAST_SHARE * sum(rows))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, most)
      .forEach(({ spec }) => drawn.add(spec));
  }

  return {
    flows: flows.filter((spec) => drawn.has(spec)).map((spec) => flowIn(spec, hour)),
    rest: sides.flatMap(({ rows, ...where }) => {
      const taken = [...drawn].filter((spec) => touches(spec, where.stock, where.side));
      const left = rows.filter((row) => !taken.some((spec) => gathers(spec, row)));
      return left.length === 0 ? [] : [{ ...where, amount: sum(left), causes: [...new Set(left.map(sayCause))] }];
    }),
  };
}

/** What moves in an hour, by the liter of tank for what has a weight, that draws a ribbon ten pixels wide. */
const TEN_PIXELS: Record<Stock, number> = {
  temperature: 0.5,
  water: 0.003,
  oxygen: 0.8,
  co2: 0.8,
  ammonia: 0.014,
  nitrite: 0.038,
  nitrate: 0.051,
  phosphate: 0.004,
  potassium: 0.004,
  iron: 0.0004,
  kh: 0.2,
  gh: 0.2,
  food: 0.001,
  waste: 0.001,
  carrion: 0.001,
  mulm: 0.001,
  debris: 0.001,
};
const BY_THE_LITER = new Set<Stock>(['temperature', 'oxygen', 'co2']);

const WIDEST = 14;
const NARROWEST = 1.6;

/** Pixels across for each flow: the square root of what it moves. Where one would be too wide to see past, all are drawn down with it. */
export function widthsOf(flows: readonly Flow[], liters: number): number[] {
  const wide = flows.map(({ spec: { stock }, amount }) => 10 * Math.sqrt(amount / (BY_THE_LITER.has(stock) ? 1 : liters) / TEN_PIXELS[stock]));
  const fit = Math.min(1, WIDEST / Math.max(...wide, NARROWEST));
  return wide.map((width) => Math.max(NARROWEST, width * fit));
}
