import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join, relative } from 'node:path';
import { execPath, version } from 'node:process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { Plugin } from 'vite';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const COMMAND = join(ROOT, 'src/lab/grow/command.ts');
const SHELF = join(ROOT, 'node_modules/.cache/aquarium-lab');
/** Milliseconds another engine's tanks are kept for whoever goes back to it. */
const KEPT_FOR = 7 * 24 * 3600 * 1000;
const MODULE = 'virtual:grown';
const RESOLVED = `\0${MODULE}`;

/** All that a grown tank comes of: change a line of it and every tank is grown again. */
const SOURCES = ['src/simulation', 'src/readings', 'src/keeper', 'src/presets', 'src/lab/grow', 'src/lab/tank/hour.ts', 'src/lab/tank/sampling.ts'];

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

async function growInto(folder: string, ids: string[]): Promise<void> {
  mkdirSync(folder, { recursive: true });
  const waiting = [...ids];
  const hand = async (): Promise<void> => {
    for (let id = waiting.shift(); id !== undefined; id = waiting.shift()) {
      await run(execPath, ['--import', 'tsx', COMMAND, id, join(folder, `${id}.json`)], { cwd: ROOT });
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, availableParallelism() - 1) }, hand));
}

async function grown(say: (line: string) => void): Promise<string> {
  const [now, ids] = [stamp(), presetIds()];
  const folder = join(SHELF, now);
  const fileOf = (id: string): string => join(folder, `${id}.json`);
  const missing = ids.filter((id) => !existsSync(fileOf(id)));
  if (missing.length > 0) {
    const started = performance.now();
    say(`growing ${missing.length} tanks, once for this engine`);
    await growInto(folder, missing);
    say(`grown in ${((performance.now() - started) / 1000).toFixed(1)} s`);
    for (const old of readdirSync(SHELF)) if (Date.now() - statSync(join(SHELF, old)).mtimeMs > KEPT_FOR) rmSync(join(SHELF, old), { recursive: true, force: true });
  }
  return `{${ids.map((id) => `${JSON.stringify(id)}:${readFileSync(fileOf(id), 'utf8')}`).join()}}`;
}

/** The presets with their last thirty days, as `virtual:grown`: kept by a stamp of the engine that grew them, and grown again whenever it is another. */
export function grownTanks(): Plugin {
  let growing: Promise<string> | null = null;
  let stamped = '';
  return {
    name: 'lab-grown-tanks',
    resolveId: (id) => (id === MODULE ? RESOLVED : undefined),
    async load(id): Promise<string | undefined> {
      if (id !== RESOLVED) return undefined;
      const now = stamp();
      if (!growing || now !== stamped) {
        stamped = now;
        growing = grown((line) => this.info(line));
        growing.catch(() => (growing = null));
      }
      return `export default JSON.parse(${JSON.stringify(await growing)});`;
    },
    handleHotUpdate({ file, server }): void {
      const module = server.moduleGraph.getModuleById(RESOLVED);
      if (module && isSource(relative(ROOT, file))) server.moduleGraph.invalidateModule(module);
    },
  };
}
