import {
  ResourceRegistry,
  isOrganicPool,
  organicPool,
  raiseAlerts,
  runHour,
  type Effect,
  type EffectPart,
  type NutrientVector,
  type ResourceKey,
  type SimulationState,
  type TunableConfig,
} from '../simulation/index.js';

/** The bed's nutrients, which its roots and its leak draw on: none of the resources an effect moves. */
const BED = {
  bedNitrate: 'nitrate',
  bedPhosphate: 'phosphate',
  bedPotassium: 'potassium',
  bedIron: 'iron',
} as const satisfies Record<string, keyof NutrientVector>;

type BedStock = keyof typeof BED;

/** Everything a ledger can be drawn up for: what the water holds, the nitrifiers, the organic pools and the bed's nutrients. */
export type Stock = Exclude<ResourceKey, 'surface' | 'flow' | 'light'> | BedStock;

const isBed = (stock: Stock): stock is BedStock => stock in BED;

/** An hour a tank went through, and what moved in it. */
export interface PassedHour {
  before: SimulationState;
  /** The tank the hour ran on, where it was acted on first. */
  opened?: SimulationState;
  transfers: readonly Effect[];
  after: SimulationState;
}

export interface LedgerRow {
  /** The transfers' source; `keeper` for what was done to the tank before the hour ran, `root-uptake` for what roots took from the bed. */
  cause: string;
  part?: EffectPart;
  /** In the stock's unit, over 0 on either side. */
  amount: number;
}

/** One stock's hour: `feeds` less `drains`, with what is `unaccounted`, is `after` less `before`. */
export interface Ledger {
  stock: Stock;
  unit: string;
  before: number;
  after: number;
  /** Largest first. */
  feeds: LedgerRow[];
  drains: LedgerRow[];
  /** Signed: what the stock moved by that no row names, no more than rounding unless a bound held it. */
  unaccounted: number;
}

const unitOf = (stock: Stock): string => {
  if (isBed(stock)) return 'mg';
  return isOrganicPool(stock) ? 'g' : ResourceRegistry[stock].unit;
};

function held(state: SimulationState, stock: Stock): number {
  if (isBed(stock)) return state.equipment.substrate.nutrients[BED[stock]];
  return isOrganicPool(stock) ? organicPool(state, stock).grams : state.resources[stock];
}

/** What a transfer moves a stock by. The bed's leak is written as what the water gains by it. */
function movedBy({ resource, source, delta }: Effect, stock: Stock): number {
  const amount = typeof delta === 'number' ? delta : delta.grams;
  if (isBed(stock)) return resource === BED[stock] && source === 'substrate-leak' ? -amount : 0;
  return resource === stock ? amount : 0;
}

/** What fed one stock over an hour and what drained it, by cause. */
export function ledger(stock: Stock, { before, opened = before, transfers, after }: PassedHour): Ledger {
  const rows = new Map<string, LedgerRow>();
  const enter = (amount: number, cause: string, part?: EffectPart): void => {
    if (amount === 0) return;
    const key = `${cause}/${part ?? ''}`;
    const row = rows.get(key);
    if (row) row.amount += amount;
    else rows.set(key, { cause, ...(part && { part }), amount });
  };

  const [start, open, end] = [before, opened, after].map((state) => held(state, stock)) as [number, number, number];
  enter(open - start, 'keeper');
  let moved = 0;
  for (const transfer of transfers) {
    const amount = movedBy(transfer, stock);
    moved += amount;
    enter(amount, transfer.source, transfer.part);
  }
  const rest = end - open - moved;
  if (isBed(stock)) enter(rest, 'root-uptake');

  const side = (sign: 1 | -1): LedgerRow[] =>
    [...rows.values()]
      .filter(({ amount }) => sign * amount > 0)
      .map((row) => ({ ...row, amount: Math.abs(row.amount) }))
      .sort((a, b) => b.amount - a.amount);
  return {
    stock,
    unit: unitOf(stock),
    before: start,
    after: end,
    feeds: side(1),
    drains: side(-1),
    unaccounted: isBed(stock) ? 0 : rest,
  };
}

/** Whatever is done to a tank before an hour runs. */
export type Act = (state: SimulationState) => SimulationState;

const untouched: Act = (state) => state;

/** One tick of a tank, `act` done to it first, with what moved. */
export function passHour(before: SimulationState, config: TunableConfig, act: Act = untouched): PassedHour {
  const opened = act(before);
  const { end, transfers } = runHour(opened, config);
  return { before, opened, transfers, after: raiseAlerts(end, config) };
}

export interface ReplayOptions {
  /** The tick the first hour wanted starts at. */
  from: number;
  /** The tick the last one ends at. */
  until: number;
  config: TunableConfig;
  /** What was done to the tank before each hour, as it was done the first time. */
  act?: Act;
}

/**
 * The hours from one tick to another over again, one at a time, off the latest
 * of the `stored` states that is no later than the first. A tank draws its
 * chances off its own state, so an hour replayed is the hour that passed.
 */
export function* replay(
  stored: Iterable<SimulationState>,
  { from, until, config, act }: ReplayOptions
): Generator<PassedHour, void, undefined> {
  let nearest: SimulationState | undefined;
  for (const state of stored) {
    if (state.tick <= from && (nearest === undefined || state.tick >= nearest.tick)) nearest = state;
  }
  if (nearest === undefined) throw new RangeError(`replay: no stored state at or before tick ${from}`);
  for (let state = nearest; state.tick < until; ) {
    const hour = passHour(state, config, act);
    if (state.tick >= from) yield hour;
    state = hour.after;
  }
}
