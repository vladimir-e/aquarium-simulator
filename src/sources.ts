import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** All that carries a tank forward, and the recipes it is carried through. Whatever a run passes its hours by is among the readings. */
export const GROWING = ['src/simulation', 'src/readings', 'src/keeper', 'src/presets'];

/** Whether a file, named from the repository's root, is a source under one of these folders or files. Tests are none. */
export const isSourceOf = (paths: readonly string[], file: string): boolean =>
  paths.some((path) => file === path || file.startsWith(`${path}/`)) && file.endsWith('.ts') && !file.endsWith('.test.ts') && !file.includes('/tests/');

const filesIn = (root: string, path: string): string[] =>
  path.endsWith('.ts') ? [path] : readdirSync(join(root, path), { recursive: true, encoding: 'utf8' }).map((file) => `${path}/${file}`);

/** A hash of every source under these folders and files: another as soon as a line of one changes. */
export function hashSources(paths: readonly string[], root = ROOT): string {
  const hash = createHash('sha256');
  const files = paths.flatMap((path) => filesIn(root, path)).filter((file) => isSourceOf(paths, file));
  for (const file of files.sort()) hash.update(file).update(readFileSync(join(root, file)));
  return hash.digest('hex').slice(0, 16);
}
