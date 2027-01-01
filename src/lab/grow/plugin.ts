import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join, relative } from 'node:path';
import { execPath, version } from 'node:process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { Plugin } from 'vite';
import type { GrownTank } from './grow.js';
import { shelved } from './shelf.js';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const COMMAND = join(ROOT, 'src/lab/grow/command.ts');
const SHELF = join(ROOT, 'node_modules/.cache/aquarium-lab');
/** Milliseconds another engine's tanks are kept for whoever goes back to it. */
const KEPT_FOR = 7 * 24 * 3600 * 1000;
/** Every tank's state, what loads the record of each, and each record. */
const MODULE = 'virtual:grown';
const RECORD = `${MODULE}/`;
const RESOLVED = `\0${MODULE}`;

/** All that a grown tank comes of: change a line of it and every tank is grown again. */
const SOURCES = ['src/simulation', 'src/readings', 'src/keeper', 'src/presets', 'src/lab/grow', 'src/lab/run', 'src/lab/figures.ts'];

const isSource = (file: string): boolean =>
  SOURCES.some((source) => file.startsWith(source)) && file.endsWith('.ts') && !file.endsWith('.test.ts') && !file.includes('/tests/');

const filesIn = (source: string): string[] =>
  source.endsWith('.ts') ? [source] : readdirSync(join(ROOT, source), { recursive: true, encoding: 'utf8' }).map((file) => `${source}/${file}`);

function stamp(): string {
  const hash = createHash('sha256').update(version);
  for (const file of SOURCES.flatMap(filesIn).filter(isSource).sort()) hash.update(file).update(readFileSync(join(ROOT, file)));
  return hash.digest('hex').slice(0, 16);
}

const presetIds = (): string[] => readdirSync(join(ROOT, 'src/presets/grown')).map((file) => file.replace('.json', ''));

const run = promisify(execFile);

/** Milliseconds a tank has to grow in, many times what one takes: a build whose engine never comes to an end fails instead of waiting. */
const GIVEN_UP = 5 * 60 * 1000;

async function growInto(folder: string, ids: string[]): Promise<void> {
  const waiting = [...ids];
  const stop = new AbortController();
  const hand = async (): Promise<void> => {
    for (let id = waiting.shift(); id !== undefined; id = waiting.shift()) {
      await run(execPath, ['--import', 'tsx', COMMAND, id, join(folder, `${id}.json`)], { cwd: ROOT, signal: stop.signal, timeout: GIVEN_UP, killSignal: 'SIGKILL' });
    }
  };
  try {
    await Promise.all(Array.from({ length: Math.max(1, availableParallelism() - 1) }, hand));
  } finally {
    stop.abort();
  }
}

function clearShelf(): void {
  for (const old of readdirSync(SHELF)) if (Date.now() - statSync(join(SHELF, old)).mtimeMs > KEPT_FOR) rmSync(join(SHELF, old), { recursive: true, force: true });
}

type Grown = Record<string, GrownTank>;

async function grown(say: (line: string) => void): Promise<Grown> {
  const ids = presetIds();
  const folder = await shelved(SHELF, stamp, async (part) => {
    const started = performance.now();
    say(`growing ${ids.length} tanks, once for this engine`);
    await growInto(part, ids);
    say(`grown in ${((performance.now() - started) / 1000).toFixed(1)} s`);
    clearShelf();
  });
  return Object.fromEntries(ids.map((id) => [id, JSON.parse(readFileSync(join(folder, `${id}.json`), 'utf8'))]));
}

const parsed = (value: unknown): string => `JSON.parse(${JSON.stringify(JSON.stringify(value))})`;

/** The presets as `virtual:grown`, the last thirty days of each in a module of its own: kept by a stamp of the engine that grew them, and grown again whenever it is another. */
export function grownTanks(): Plugin {
  let growing: Promise<Grown> | null = null;
  let stamped = '';
  return {
    name: 'lab-grown-tanks',
    resolveId: (id) => (id === MODULE || id.startsWith(RECORD) ? `\0${id}` : undefined),
    async load(id): Promise<string | undefined> {
      if (!id.startsWith(RESOLVED)) return undefined;
      const now = stamp();
      if (!growing || now !== stamped) {
        stamped = now;
        growing = grown((line) => this.info(line));
        growing.catch(() => (growing = null));
      }
      const tanks = await growing;
      if (id !== RESOLVED) {
        const { history, hour, day, days } = tanks[id.slice(`\0${RECORD}`.length)]!;
        return `export default ${parsed({ history, hour, day, days })};`;
      }
      const states = Object.fromEntries(Object.entries(tanks).map(([each, { state }]) => [each, state]));
      const records = Object.keys(tanks).map((each) => `${JSON.stringify(each)}:()=>import(${JSON.stringify(RECORD + each)})`);
      return `export const states = ${parsed(states)};export const records = {${records.join()}};`;
    },
    handleHotUpdate({ file, server }): void {
      if (!isSource(relative(ROOT, file))) return;
      for (const [id, module] of server.moduleGraph.idToModuleMap) if (id.startsWith(RESOLVED)) server.moduleGraph.invalidateModule(module);
    },
  };
}
