import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { STATE_VERSION, type SimulationState } from '../../simulation/index.js';
import { PRESETS, growPreset, type Grown, type Recipe } from '../../presets/authoring.js';
import { GROWING, hashSources } from '../../sources.js';
import { SCENARIO_RECIPES } from '../scenarios/recipes.js';
import { drift } from './drift.js';

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

/** Every recipe grown ahead of time, by the folder under `src` its tank is saved in. */
const SHELVES: { folder: string; recipes: readonly Recipe[] }[] = [
  { folder: 'presets/grown', recipes: PRESETS },
  { folder: 'cli/scenarios/grown', recipes: SCENARIO_RECIPES },
];

export const CACHED_RECIPES: readonly Recipe[] = SHELVES.flatMap(({ recipes }) => recipes);

interface SavedTank {
  stamp: string;
  state: SimulationState;
}

/** The hash of the sources every saved tank was last grown under, on both shelves. */
export const SOURCES_STAMP = 'presets/grown.stamp';

const SOURCES = hashSources(GROWING);

/** Whether the saved tanks are of the sources as they stand. A stamp in conflict is of none. */
export function sourcesStand(src = SRC): boolean {
  const file = join(src, SOURCES_STAMP);
  return existsSync(file) && readFileSync(file, 'utf8').trim() === SOURCES;
}

export const stampSources = (src = SRC): void => writeFileSync(join(src, SOURCES_STAMP), `${SOURCES}\n`, 'utf8');

export const dropSourcesStamp = (src = SRC): void => rmSync(join(src, SOURCES_STAMP), { force: true });

/** What a saved tank is of: its recipe and the version it is saved at. */
export function stampOf({ tank, life, age, rngSeed }: Recipe): string {
  const grownFrom = JSON.stringify([STATE_VERSION, tank, life, age, rngSeed]);
  return createHash('sha256').update(grownFrom).digest('hex').slice(0, 16);
}

function fileOf(id: string, src: string): string | undefined {
  const shelf = SHELVES.find(({ recipes }) => recipes.some((recipe) => recipe.id === id));
  return shelf && join(src, shelf.folder, `${id}.json`);
}

class UnreadableTank extends Error {}

export function readSaved(id: string, src = SRC): SavedTank | undefined {
  const file = fileOf(id, src);
  if (file === undefined || !existsSync(file)) return undefined;
  const text = readFileSync(file, 'utf8');
  try {
    return JSON.parse(text) as SavedTank;
  } catch (cause) {
    throw new UnreadableTank(`${file} does not parse. Run "npm run presets" to grow it again.`, { cause });
  }
}

/** The saved tank, or none where its file does not parse, as one in conflict does not. */
function salvage(id: string, src: string): SavedTank | undefined {
  try {
    return readSaved(id, src);
  } catch (error) {
    if (error instanceof UnreadableTank) return undefined;
    throw error;
  }
}

/** Where a saved tank parts from the one grown now, past the noise of floating point. */
export const driftFrom = (saved: SavedTank, grown: SimulationState): string[] => drift(saved.state, JSON.parse(JSON.stringify(grown)));

/** Saves a recipe's tank, and answers the bytes it took. One that grew as it was saved keeps the state it has. */
export function save(recipe: Recipe, state: SimulationState, src = SRC): number {
  const file = fileOf(recipe.id, src);
  if (file === undefined) throw new Error(`No recipe "${recipe.id}" is grown ahead of time.`);
  const saved = salvage(recipe.id, src);
  const kept = saved !== undefined && driftFrom(saved, state).length === 0 ? saved.state : state;
  const text = `${JSON.stringify({ stamp: stampOf(recipe), state: kept } satisfies SavedTank)}\n`;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text, 'utf8');
  return text.length;
}

/** A recipe's tank off its saved file, or grown now where the recipe or the engine is not the one it was saved for. */
export function openGrown(recipe: Recipe, src = SRC): Grown {
  const saved = sourcesStand(src) ? readSaved(recipe.id, src) : undefined;
  return saved?.stamp === stampOf(recipe) ? { state: saved.state, refusals: [], faults: [] } : growPreset(recipe);
}
