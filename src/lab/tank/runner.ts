import { wrap } from 'comlink';
import type { SimulationState } from '../../index.js';
import type { Keeper, Run } from '../../keeper/index.js';
import type { Runner } from './runner.worker.js';

export type RunTank = (state: SimulationState, keeper: Keeper, untilTick: number) => Promise<Run>;

/** The engine on a thread of its own: an hour takes milliseconds, a season seconds, and the fish never stop for either. */
export function startRunner(): RunTank {
  const runner = wrap<Runner>(new Worker(new URL('./runner.worker.ts', import.meta.url), { type: 'module' }));
  return (state, keeper, untilTick) => runner.run(state, keeper, untilTick);
}
