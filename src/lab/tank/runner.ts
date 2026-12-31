import { wrap, type Remote } from 'comlink';
import type { Life, LivedOn } from '../hands/keeping.js';
import type { Runner } from './runner.worker.js';

export type RunTank = (life: Life, untilTick: number) => Promise<LivedOn>;

export type Thread = <T>(ask: (runner: Remote<Runner>) => Promise<T>) => Promise<T>;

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
  return <T>(ask: (runner: Remote<Runner>) => Promise<T>) =>
    new Promise<T>((done, fail) => {
      const send = async (): Promise<T> => ask((runner ??= start()));
      asked.add(fail);
      send()
        .then(done, fail)
        .finally(() => asked.delete(fail));
    });
}

/** An hour takes milliseconds and a season seconds, and the fish never stop for either. */
export function startRunner(): RunTank {
  const thread = startThread();
  return (life, untilTick) => thread((runner) => runner.run(life, untilTick));
}

export interface Asked {
  /** What tells it from every other asked for. */
  key: string;
  run: (runner: Remote<Runner>) => Promise<unknown>;
  /** Told once, with null where it could not be run. */
  seen: (answer: unknown) => void;
}

export const asking = <T>(key: string, run: (runner: Remote<Runner>) => Promise<T>, seen: (answer: T | null) => void): Asked => ({ key, run, seen: seen as Asked['seen'] });

/**
 * Runs what is asked for ahead of its time, first asked first run. Asking again
 * drops whatever was still waiting, and what is already running tells whoever
 * asked for it last.
 */
export type Foresee = (wanted: Asked[]) => void;

const MOST_THREADS = 3;
const threadsToSpare = (): number => Math.min(MOST_THREADS, Math.max(1, window.navigator.hardwareConcurrency - 2));

export function startForesight(start: () => Thread = startThread, most: number = threadsToSpare()): Foresee {
  const idle: Thread[] = [];
  const running = new Map<string, Asked['seen']>();
  let waiting: Asked[] = [];
  let threads = 0;

  const next = (): void => {
    while (waiting.length > 0) {
      if (idle.length === 0 && threads < most) {
        idle.push(start());
        threads++;
      }
      const thread = idle.pop();
      if (!thread) return;
      const { key, run, seen } = waiting.shift()!;
      running.set(key, seen);
      void thread(async (runner) => run(runner))
        .catch(() => null)
        .then((answer) => {
          const tell = running.get(key)!;
          running.delete(key);
          idle.push(thread);
          next();
          tell(answer);
        });
    }
  };

  return (wanted) => {
    waiting = [];
    for (const asked of wanted) {
      if (running.has(asked.key)) running.set(asked.key, asked.seen);
      else waiting.push(asked);
    }
    next();
  };
}
