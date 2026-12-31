import { DEFAULT_CONFIG, type SimulationState } from '../../index.js';
import { openKeeper, type Keeper } from '../../keeper/index.js';
import { ledger, passHour, type Ledger, type LedgerStock } from '../../readings/index.js';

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

/** The hour that opens from a tank, its keeper seeing to it first. */
export function hourFrom(state: SimulationState, keeper: Keeper): LastHour {
  const passed = passHour(state, DEFAULT_CONFIG, openKeeper(state, keeper, DEFAULT_CONFIG));
  return { tick: passed.after.tick, ledgers: Object.fromEntries(STOCKS.map((stock) => [stock, ledger(stock, passed)])) as LastHour['ledgers'] };
}
