import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_CONFIG, STATE_VERSION, type SimulationState, type TunableConfig } from '../../simulation/index.js';
import { PRESETS, growPreset, type Grown, type Recipe } from '../../presets/authoring.js';
import { SCENARIO_RECIPES } from '../scenarios/recipes.js';

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

/** Every recipe grown ahead of time, by the folder its tank is saved in. */
const SHELVES: { folder: string; recipes: readonly Recipe[] }[] = [
  { folder: join(SRC, 'presets/grown'), recipes: PRESETS },
  { folder: join(SRC, 'cli/scenarios/grown'), recipes: SCENARIO_RECIPES },
];

export const CACHED_RECIPES: readonly Recipe[] = SHELVES.flatMap(({ recipes }) => recipes);

interface SavedTank {
  stamp: string;
  state: SimulationState;
}

/** What a grown tank came of: its recipe, the constants it grew under and the version it is saved at. */
export function stampOf({ tank, life, age, rngSeed }: Recipe, config: TunableConfig = DEFAULT_CONFIG): string {
  const grownFrom = JSON.stringify([STATE_VERSION, tank, life, age, rngSeed, config]);
  return createHash('sha256').update(grownFrom).digest('hex').slice(0, 16);
}

function fileOf(id: string): string | undefined {
  const shelf = SHELVES.find(({ recipes }) => recipes.some((recipe) => recipe.id === id));
  return shelf && join(shelf.folder, `${id}.json`);
}

export function readSaved(id: string): SavedTank | undefined {
  const file = fileOf(id);
  return file !== undefined && existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as SavedTank) : undefined;
}

/** Saves a recipe's tank, and answers the bytes it took. */
export function save(recipe: Recipe, state: SimulationState): number {
  const file = fileOf(recipe.id);
  if (file === undefined) throw new Error(`No recipe "${recipe.id}" is grown ahead of time.`);
  const text = `${JSON.stringify({ stamp: stampOf(recipe), state } satisfies SavedTank)}\n`;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text, 'utf8');
  return text.length;
}

/** A recipe's tank off its saved file, or grown now where the recipe or the constants are not the ones it was saved for. */
export function openGrown(recipe: Recipe, config: TunableConfig): Grown {
  const saved = readSaved(recipe.id);
  return saved?.stamp === stampOf(recipe, config) ? { state: saved.state, refusals: [] } : growPreset(recipe, config);
}
