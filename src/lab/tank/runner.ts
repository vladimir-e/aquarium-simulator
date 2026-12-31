import { wrap, type Remote } from 'comlink';
import type { SimulationState } from '../../index.js';
import type { Keeper, Run } from '../../keeper/index.js';
import type { Forecast } from '../hands/forecast.js';
import type { Runner } from './runner.worker.js';

export type RunTank = (state: SimulationState, keeper: Keeper, untilTick: number) => Promise<Run>;

/** A tank whose next two days are wanted. */
export interface Asked {
  /** What tells it from every other asked for. */
  key: string;
  state: () => SimulationState;
  keeper: Keeper;
  seen: (forecast: Forecast) => void;
}

/** Runs what is asked for ahead of its time, first asked first run. Asking again drops whatever was still waiting. */
export type Foresee = (wanted: Asked[]) => void;

const start = (): Remote<Runner> => wrap<Runner>(new Worker(new URL('./runner.worker.ts', import.meta.url), { type: 'module' }));

/** The engine on a thread of its own: an hour takes milliseconds, a season seconds, and the fish never stop for either. */
export function startRunner(): RunTank {
  const runner = start();
  return (state, keeper, untilTick) => runner.run(state, keeper, untilTick);
}

const THREADS = 3;

/** Forecasts on threads beside the runner's, started when one is first asked for. */
export function startForesight(): Foresee {
  const idle: Remote<Runner>[] = [];
  const running = new Set<string>();
  let waiting: Asked[] = [];
  let threads = 0;

  const next = (): void => {
    while (waiting.length > 0) {
      if (idle.length === 0 && threads < Math.min(THREADS, Math.max(1, window.navigator.hardwareConcurrency - 2))) {
        idle.push(start());
        threads++;
      }
      const thread = idle.pop();
      if (!thread) return;
      const { key, state, keeper, seen } = waiting.shift()!;
      running.add(key);
      void thread
        .forecast(state(), keeper)
        .then(seen)
        .finally(() => {
          running.delete(key);
          idle.push(thread);
          next();
        });
    }
  };

  return (wanted) => {
    waiting = wanted.filter(({ key }) => !running.has(key));
    next();
  };
}
