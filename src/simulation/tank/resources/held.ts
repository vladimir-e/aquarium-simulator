/** What a tank holds of each stock, read and written where its record says it is kept. */

import { eachElement, elements, NO_ORGANICS, type Organics } from '../../base/organics.js';
import { sum } from '../../base/sum.js';
import type { SimulationState } from '../state.js';
import { STOCKS, type Held, type StockKey, type StockRecord } from './stocks.js';

type Holding = Pick<SimulationState, 'resources' | 'equipment'>;

interface Keeping {
  read: (tank: Holding, field: string) => Held;
  /** Keeps what it has room for: what it reads back is what landed. */
  write: (draft: Holding, field: string, held: Held) => void;
}

const inFields = (of: (tank: Holding) => object): Keeping => ({
  read: (tank, field): Held => (of(tank) as Record<string, Held>)[field],
  write: (draft, field, held): void => {
    (of(draft) as Record<string, Held>)[field] = held;
  },
});

const woodTannins = ({ equipment: { hardscape } }: Holding): number => sum(hardscape.items.map(({ tannins }) => tannins));

const PLACES: Record<StockRecord['at'], Keeping> = {
  water: inFields(({ resources }) => resources),
  bed: inFields(({ equipment }) => equipment.substrate),
  bedNutrients: inFields(({ equipment }) => equipment.substrate.nutrients),
  filter: inFields(({ equipment }) => equipment.filter),
  /** Kept by the piece, each holding its share of the whole as the whole runs down. */
  wood: {
    read: woodTannins,
    write: (draft, _, held) => {
      const before = woodTannins(draft);
      if (before <= 0) return;
      for (const item of draft.equipment.hardscape.items) item.tannins = (held as number) * (item.tannins / before);
    },
  },
};

/** How much of a stock the tank holds: organic matter with its content, all else in the stock's unit. */
export function stockHeld<K extends StockKey>(tank: Holding, stock: K): Held<K> {
  const { at, field = stock }: StockRecord = STOCKS[stock];
  return PLACES[at].read(tank, field) as Held<K>;
}

/** Worked out of what several hold or move of one stock: the amounts themselves, or the weight and each element of organic matter on its own. */
export const eachAmount = (work: (...amounts: number[]) => number, ...of: readonly Held[]): Held =>
  typeof of[0] === 'number' ? work(...(of as number[])) : eachElement(work, ...(of as Organics[]));

/** Whether it is a finite amount, every element of organic matter with it. */
export const isAmount = (held: Held): boolean =>
  typeof held === 'number' ? Number.isFinite(held) : [held.grams, ...Object.values(elements(held))].every(Number.isFinite);

/** The share of what met in a stock that rounding may put it past a bound by. */
const ROUNDING = 1e-9;

/** Matter of no weight is none, but for an element left standing by more than rounding. */
const settled = (level: Held, rounding: Held): Held => {
  if (typeof level === 'number' || level.grams > 0) return level;
  const dust = elements(rounding as Organics);
  return Object.entries(elements(level)).every(([element, amount]) => amount <= dust[element as keyof typeof dust]) ? NO_ORGANICS : level;
};

/**
 * Moves a stock in a draft by `deltas` netted, to `level` where that is known
 * outright, stopping it at its bounds, and answers how far past them it was
 * asked to go: nothing where rounding alone would have taken it there. Asked to
 * a level that is no finite amount, it stays where it was, and the answer is
 * null. The one place a stock is held, for `applyEffects` alone, which has the
 * move on the books.
 */
export function moveStock(draft: Holding & Pick<SimulationState, 'tank'>, stock: StockKey, deltas: readonly Held[], level?: Held): Held | null {
  const { at, field = stock, bounds }: StockRecord = STOCKS[stock];
  const max = bounds.max === 'capacity' ? draft.tank.capacity : bounds.max;
  const was = stockHeld(draft, stock);
  const asked = level ?? eachAmount((...amounts) => sum(amounts), was, ...deltas);
  if (!isAmount(asked)) return null;
  const rounding = eachAmount((...amounts) => ROUNDING * sum(amounts.map(Math.abs)), was, ...deltas);
  // One handed in past a bound is moved no further out, and is not pulled back.
  const held = eachAmount((ask, from) => Math.max(Math.min(bounds.min, from), Math.min(Math.max(max, from), ask)), asked, was);
  PLACES[at].write(draft, field, settled(held, rounding));
  return eachAmount((ask, landed, slack) => (Math.abs(ask - landed) > slack ? ask - landed : 0), asked, stockHeld(draft, stock), rounding);
}
