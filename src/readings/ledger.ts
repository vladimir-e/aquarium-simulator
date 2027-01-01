import {
  ResourceRegistry,
  isOrganicPool,
  organicPool,
  raiseAlerts,
  runHour,
  type Cause,
  type Caused,
  type Effect,
  type NutrientVector,
  type ResourceKey,
  type SimulationState,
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
export type LedgerStock = Exclude<ResourceKey, 'surface' | 'flow' | 'light'> | BedStock;

const isBed = (stock: LedgerStock): stock is BedStock => stock in BED;

/** An hour a tank went through, and what moved in it. */
export interface PassedHour {
  before: SimulationState;
  /** The tank the hour ran on, where it was acted on first. */
  opened: SimulationState;
  transfers: readonly Effect[];
  /** The bed's nutrients as the flora met them and as it left them: what roots take, no transfer carries. */
  bed: { met: NutrientVector; left: NutrientVector };
  after: SimulationState;
}

/** What one cause moved: its transfers, or for `keeper` what was done to the tank before the hour ran, and for `root-uptake` what roots took from the bed. */
export type LedgerRow = Caused & {
  /** In the stock's unit, over 0 on either side. */
  amount: number;
};

/** One stock's hour: `feeds` less `drains`, with what is `unaccounted`, is `after` less `before`. */
export interface Ledger {
  stock: LedgerStock;
  unit: string;
  before: number;
  after: number;
  /** Largest first. */
  feeds: LedgerRow[];
  drains: LedgerRow[];
  /** Signed: what the stock moved by that no row names, no more than rounding unless a bound held it. */
  unaccounted: number;
}

const unitOf = (stock: LedgerStock): string => {
  if (isBed(stock)) return 'mg';
  return isOrganicPool(stock) ? 'g' : ResourceRegistry[stock].unit;
};

function held(state: SimulationState, stock: LedgerStock): number {
  if (isBed(stock)) return state.equipment.substrate.nutrients[BED[stock]];
  return isOrganicPool(stock) ? organicPool(state, stock).grams : state.resources[stock];
}

/** What trades the bed's nutrients with the water, and with nothing else: what one gives the water, the bed gives up. */
const BED_TRADES: ReadonlySet<Cause> = new Set(['substrate-leak', 'substrate-binding']);

/** What a transfer moves a stock by. */
function movedBy({ resource, cause, delta }: Effect, stock: LedgerStock): number {
  const amount = typeof delta === 'number' ? delta : delta.grams;
  if (isBed(stock)) return resource === BED[stock] && BED_TRADES.has(cause) ? -amount : 0;
  return resource === stock ? amount : 0;
}

/** What fed one stock over an hour and what drained it, by cause. */
export function ledger(stock: LedgerStock, { before, opened, transfers, bed, after }: PassedHour): Ledger {
  const rows = new Map<string, LedgerRow>();
  const enter = (amount: number, { cause, part }: Caused): void => {
    if (amount === 0) return;
    const key = `${cause}/${part ?? ''}`;
    const row = rows.get(key);
    if (row) row.amount += amount;
    else rows.set(key, { cause, ...(part && { part }), amount } as LedgerRow);
  };

  const [start, open, end] = [before, opened, after].map((state) => held(state, stock)) as [number, number, number];
  enter(open - start, { cause: 'keeper' });
  const rooted = isBed(stock) ? bed.left[BED[stock]] - bed.met[BED[stock]] : 0;
  enter(rooted, { cause: 'root-uptake' });
  let moved = rooted;
  for (const transfer of transfers) {
    const amount = movedBy(transfer, stock);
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
    unit: unitOf(stock),
    before: start,
    after: end,
    feeds: side(1),
    drains: side(-1),
    unaccounted: end - open - moved,
  };
}

/** Whatever is done to a tank before an hour runs. */
export type BeforeHour = (state: SimulationState) => SimulationState;

const untouched: BeforeHour = (state) => state;

/** One tick of a tank, `beforeHour` done to it first, with what moved. */
export function passHour(before: SimulationState, beforeHour: BeforeHour = untouched): PassedHour {
  const opened = beforeHour(before);
  const { settled, planted, transfers, end } = runHour(opened);
  const bed = { met: settled.equipment.substrate.nutrients, left: planted.equipment.substrate.nutrients };
  return { before, opened, transfers, bed, after: raiseAlerts(end) };
}

export interface ReplayOptions {
  /** The tick the first hour wanted starts at. */
  from: number;
  /** The tick the last one ends at. */
  until: number;
  /** What was done to the tank before each hour, as it was done the first time. */
  beforeHour?: BeforeHour;
}

/**
 * The hours from one tick to another over again, one at a time, off the latest
 * of the `stored` states that is no later than the first. A tank draws its
 * chances off its own state, so an hour replayed is the hour that passed.
 */
export function* replay(
  stored: Iterable<SimulationState>,
  { from, until, beforeHour }: ReplayOptions
): Generator<PassedHour, void, undefined> {
  let nearest: SimulationState | undefined;
  for (const state of stored) {
    if (state.tick <= from && (nearest === undefined || state.tick >= nearest.tick)) nearest = state;
  }
  if (nearest === undefined) throw new RangeError(`replay: no stored state at or before tick ${from}`);
  for (let state = nearest; state.tick < until; ) {
    const hour = passHour(state, beforeHour);
    if (state.tick >= from) yield hour;
    state = hour.after;
  }
}
