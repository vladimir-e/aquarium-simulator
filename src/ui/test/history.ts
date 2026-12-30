import { DEFAULT_CONFIG, createSimulation } from '../../simulation/index.js';
import { historyOf, type History } from '../../keeper/index.js';
import { READING_IDS, type ReadingId } from '../../readings/index.js';

/** A quiet tank's history over `ticks`, with the readings named reading as told at each. */
export function historyOver(ticks: number[], reads: Partial<Record<ReadingId, (tick: number) => number>> = {}): History {
  const quiet = historyOf(createSimulation({ tankCapacity: 100 }), DEFAULT_CONFIG);
  const readings = Object.fromEntries(
    READING_IDS.map((id) => [id, ticks.map((tick) => reads[id]?.(tick) ?? quiet.readings[id][0])])
  ) as unknown as History['readings'];
  return { ...quiet, ticks, readings };
}

/** Every tick from `from` through `to`. */
export const hours = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i);
