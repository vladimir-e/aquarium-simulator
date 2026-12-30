import { fork } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { dirname, join } from 'node:path';
import { clearTimeout, setTimeout } from 'node:timers';
import { fileURLToPath } from 'node:url';
import type { Outcome } from './outcome.js';

const WORKER = join(dirname(fileURLToPath(import.meta.url)), 'worker.ts');

/** Several times what the longest case takes on a slow machine. */
const LIMIT_SECONDS = 180;

export interface PoolOptions {
  worker?: string;
  /** Seconds a case may run before its worker is killed. */
  limitSeconds?: number;
}

/**
 * Runs the cases over the machine's cores, each core on the next as it finishes
 * one, and answers in the order asked. A case that hangs or takes its worker
 * down is lost by name, and the rest go on in a new one.
 */
export async function runCases(
  ids: readonly string[],
  { worker: script = WORKER, limitSeconds = LIMIT_SECONDS }: PoolOptions = {}
): Promise<Outcome[]> {
  const outcomes = new Map<string, Outcome>();
  const waiting = [...ids];

  const work = (): Promise<void> =>
    new Promise((resolve, reject) => {
      const worker = fork(script);
      let running: string | undefined;
      let limit: ReturnType<typeof setTimeout> | undefined;

      const next = (): void => {
        running = waiting.shift();
        if (running === undefined) {
          worker.disconnect();
          return;
        }
        worker.send(running);
        limit = setTimeout(() => {
          lose(`did not finish in ${limitSeconds} s`);
          worker.kill('SIGKILL');
        }, limitSeconds * 1000);
      };
      const settle = (outcome: Outcome): void => {
        clearTimeout(limit);
        outcomes.set(outcome.id, outcome);
        running = undefined;
      };
      const lose = (why: string): void => {
        if (running !== undefined) settle({ kind: 'lost', id: running, faults: [`${running}: ${why}`] });
      };

      worker.on('message', (outcome: Outcome) => {
        if (outcome.id !== running) return;
        settle(outcome);
        next();
      });
      worker.on('error', reject);
      worker.on('exit', () => {
        lose('its process died');
        resolve(waiting.length > 0 ? work() : undefined);
      });
      next();
    });

  await Promise.all(Array.from({ length: Math.min(availableParallelism(), ids.length) }, work));
  return ids.map((id) => outcomes.get(id)!);
}
