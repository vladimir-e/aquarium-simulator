/** What a tank holds of each stock, read and written where its record says it is kept. */

import { addOrganics } from '../core/organics.js';
import { sum } from '../core/sum.js';
import type { SimulationState } from '../state.js';
import { STOCKS, type Held, type StockKey, type StockRecord } from './stocks.js';

export type Holding = Pick<SimulationState, 'resources' | 'equipment'>;

interface Keeping {
  read: (tank: Holding, field: string) => Held;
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
      if (before <= 0) {
        if ((held as number) > 0) throw new RangeError('No wood in the tank holds tannins to add to: a piece brings its own');
        return;
      }
      for (const item of draft.equipment.hardscape.items) item.tannins = (held as number) * (item.tannins / before);
    },
  },
};

/** How much of a stock the tank holds: organic matter with its content, all else in the stock's unit. */
export function stockHeld<K extends StockKey>(tank: Holding, stock: K): Held<K> {
  const { at, field = stock }: StockRecord = STOCKS[stock];
  return PLACES[at].read(tank, field) as Held<K>;
}

/** Writes a stock's level into a draft, held to its bounds. For `applyEffects` and `moveTo` alone, which have the move on the books. */
export function holdStock(draft: Holding & Pick<SimulationState, 'tank'>, stock: StockKey, level: Held): void {
  const { at, field = stock, bounds }: StockRecord = STOCKS[stock];
  const max = bounds.max === 'capacity' ? draft.tank.capacity : bounds.max;
  PLACES[at].write(draft, field, typeof level === 'number' ? Math.max(bounds.min, Math.min(max, level)) : addOrganics(level));
}
