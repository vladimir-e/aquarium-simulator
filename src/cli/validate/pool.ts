import { fork } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Outcome } from './cases.js';

const WORKER = join(dirname(fileURLToPath(import.meta.url)), 'worker.ts');

/** Runs the cases over the machine's cores, each core on the next as it finishes one, and answers in the order asked. */
export async function runCases(ids: readonly string[]): Promise<Outcome[]> {
  const outcomes = new Map<string, Outcome>();
  const waiting = [...ids];

  const work = (): Promise<void> =>
    new Promise((resolve, reject) => {
      const worker = fork(WORKER);
      let running: string | undefined;
      const next = (): void => {
        running = waiting.shift();
        if (running === undefined) worker.disconnect();
        else worker.send(running);
      };
      worker.on('message', (outcome: Outcome) => {
        outcomes.set(outcome.id, outcome);
        next();
      });
      worker.on('exit', () => (running === undefined ? resolve() : reject(new Error(`${running} did not finish.`))));
      next();
    });

  await Promise.all(Array.from({ length: Math.min(availableParallelism(), ids.length) }, work));
  return ids.map((id) => outcomes.get(id)!);
}
