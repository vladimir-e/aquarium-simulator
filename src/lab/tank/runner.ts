import { wrap, type Remote } from 'comlink';
import type { SimulationState } from '../../index.js';
import type { Keeper, Run } from '../../keeper/index.js';
import type { Forecast } from '../hands/forecast.js';
import type { Runner } from './runner.worker.js';

export type RunTank = (state: SimulationState, keeper: Keeper, untilTick: number) => Promise<Run>;

type Thread = <T>(ask: (runner: Remote<Runner>) => Promise<T>) => Promise<T>;

/** The engine on a thread of its own. One that breaks, or never loads, fails whatever was asked of it, and the next thing asked starts another. */
function startThread(): Thread {
  const asked = new Set<(why: Error) => void>();
  let runner: Remote<Runner> | null = null;

  const start = (): Remote<Runner> => {
    const worker = new Worker(new URL('./runner.worker.ts', import.meta.url), { type: 'module' });
    worker.addEventListener('error', ({ message }) => {
      runner = null;
      worker.terminate();
      for (const fail of asked) fail(new Error(message || 'The worker did not load'));
    });
    return wrap<Runner>(worker);
  };

  runner = start();
  return (ask) =>
    new Promise((done, fail) => {
      asked.add(fail);
      ask((runner ??= start()))
        .then(done, fail)
        .finally(() => asked.delete(fail));
    });
}

/** An hour takes milliseconds and a season seconds, and the fish never stop for either. */
export function startRunner(): RunTank {
  const thread = startThread();
  return (state, keeper, untilTick) => thread((runner) => runner.run(state, keeper, untilTick));
}

export interface Asked {
  /** What tells it from every other asked for. */
  key: string;
  state: () => SimulationState;
  keeper: Keeper;
  /** Told once, with null where the days could not be run. */
  seen: (forecast: Forecast | null) => void;
}

/** Runs what is asked for ahead of its time, first asked first run. Asking again drops whatever was still waiting. */
export type Foresee = (wanted: Asked[]) => void;

const THREADS = 3;

export function startForesight(): Foresee {
  const idle: Thread[] = [];
  const running = new Set<string>();
  let waiting: Asked[] = [];
  let threads = 0;

  const next = (): void => {
    while (waiting.length > 0) {
      if (idle.length === 0 && threads < Math.min(THREADS, Math.max(1, window.navigator.hardwareConcurrency - 2))) {
        idle.push(startThread());
        threads++;
      }
      const thread = idle.pop();
      if (!thread) return;
      const { key, state, keeper, seen } = waiting.shift()!;
      running.add(key);
      void thread((runner) => runner.forecast(state(), keeper))
        .catch(() => null)
        .then((forecast) => {
          running.delete(key);
          idle.push(thread);
          seen(forecast);
          next();
        });
    }
  };

  return (wanted) => {
    waiting = wanted.filter(({ key }) => !running.has(key));
    next();
  };
}
