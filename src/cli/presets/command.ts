import { performance } from 'node:perf_hooks';
import { dayOf } from '../../keeper/index.js';
import { growPreset, type Recipe } from '../../presets/authoring.js';
import { invokedDirectly } from '../entry.js';
import { CACHED_RECIPES, readSaved, save, stampOf } from './cache.js';
import { drift } from './drift.js';

const out = (text: string): void => {
  process.stdout.write(`${text}\n`);
};

function pick(ids: string[]): readonly Recipe[] {
  const unknown = ids.filter((id) => !CACHED_RECIPES.some((recipe) => recipe.id === id));
  if (unknown.length > 0) {
    throw new Error(`Unknown recipe ${unknown.join(', ')}. Known: ${CACHED_RECIPES.map(({ id }) => id).join(', ')}`);
  }
  return ids.length === 0 ? CACHED_RECIPES : CACHED_RECIPES.filter(({ id }) => ids.includes(id));
}

function grow(recipe: Recipe): string {
  const { state, refusals } = growPreset(recipe);
  const bytes = save(recipe, state);
  const refused = new Set(refusals.map(({ tick, type, message }) => `\n  day ${dayOf(tick)}, ${type} refused: ${message}`));
  return `${(bytes / 1024).toFixed(0)} KB${[...refused].join('')}`;
}

/** What parts a recipe's saved tank from the one it grows today, or null where nothing does. */
function stale(recipe: Recipe): string | null {
  const saved = readSaved(recipe.id);
  if (saved === undefined) return 'was never grown';
  if (saved.stamp !== stampOf(recipe)) return 'was grown from another recipe, or under other constants';
  const moved = drift(saved.state, JSON.parse(JSON.stringify(growPreset(recipe).state)));
  return moved.length === 0 ? null : `grows differently now, in ${moved.length} place(s): ${moved.slice(0, 3).join('; ')}`;
}

export function presetsCommand(argv: string[]): void {
  const flags = argv.filter((arg) => arg.startsWith('--'));
  if (flags.some((flag) => flag !== '--check')) throw new Error(`presets takes --check and recipe ids, got ${flags.join(' ')}.`);
  const checking = flags.length > 0;
  const recipes = pick(argv.filter((arg) => !arg.startsWith('--')));

  const started = performance.now();
  let failed = 0;
  for (const recipe of recipes) {
    const from = performance.now();
    const fault = checking ? stale(recipe) : null;
    const told = checking ? (fault ?? 'as saved') : grow(recipe);
    if (fault !== null) failed++;
    out(`${recipe.id.padEnd(18)}${`${recipe.age} d`.padStart(6)}${((performance.now() - from) / 1000).toFixed(1).padStart(7)} s  ${told}`);
  }
  out(`${recipes.length} tanks in ${((performance.now() - started) / 1000).toFixed(1)} s`);
  if (failed > 0) throw new Error(`${failed} saved tank(s) out of date. Run "npm run presets".`);
}

if (invokedDirectly(import.meta.url)) {
  try {
    presetsCommand(process.argv.slice(2));
  } catch (err) {
    process.stderr.write(`${(err as Error).message}\n`);
    process.exit(1);
  }
}
