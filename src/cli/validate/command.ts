import { writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { invokedDirectly } from '../entry.js';
import { CASE_IDS } from './cases.js';
import { wrongInCase, type Outcome } from './outcome.js';
import { runCases } from './pool.js';
import { renderReport } from './report.js';

export interface ValidateArgs {
  ids: readonly string[];
  json: string | true | undefined;
}

export function parseValidateArgs(argv: readonly string[]): ValidateArgs {
  const [flags, named] = [argv.filter((arg) => arg.startsWith('--')), argv.filter((arg) => !arg.startsWith('--'))];
  const unknownFlag = flags.find((flag) => flag !== '--json' && !/^--json=./.test(flag));
  if (unknownFlag !== undefined) throw new Error(`validate takes --json[=<file>] and case names, got ${unknownFlag}.`);
  const unknown = named.find((id) => !CASE_IDS.includes(id));
  if (unknown !== undefined) throw new Error(`Unknown case "${unknown}". Known: ${CASE_IDS.join(', ')}`);
  const json = flags.at(-1);
  return {
    ids: named.length === 0 ? CASE_IDS : CASE_IDS.filter((id) => named.includes(id)),
    json: json === undefined ? undefined : json === '--json' || json.slice('--json='.length),
  };
}

/** Runs the cases and prints what came of them; answers whether all that should hold did. */
export async function validateCommand(
  argv: readonly string[],
  run: (ids: readonly string[]) => Promise<Outcome[]> = runCases
): Promise<boolean> {
  const out = (text: string): void => void process.stdout.write(`${text}\n`);
  const { ids, json } = parseValidateArgs(argv);
  const started = performance.now();
  const outcomes = await run(ids);
  const failed = outcomes.flatMap(wrongInCase);

  const data = JSON.stringify({ failed, outcomes }, null, 2);
  if (typeof json === 'string') writeFileSync(json, `${data}\n`, 'utf8');
  if (json === true) out(data);
  else {
    const seconds = ((performance.now() - started) / 1000).toFixed(0);
    out(`${renderReport(outcomes)}\n\n${ids.length} cases in ${seconds} s: ${failed.length === 0 ? 'all that should hold does' : `${failed.length} failed`}.`);
  }
  return failed.length === 0;
}

if (invokedDirectly(import.meta.url)) {
  validateCommand(process.argv.slice(2)).then(
    (held) => {
      process.exitCode = held ? 0 : 1;
    },
    (err: Error) => {
      process.stderr.write(`${err.message}\n`);
      process.exit(1);
    }
  );
}
