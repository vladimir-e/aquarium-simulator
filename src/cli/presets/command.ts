import { performance } from 'node:perf_hooks';
import { dayOf } from '../../keeper/index.js';
import { growPreset, type Grown, type Recipe } from '../../presets/authoring.js';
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

/** The chores of a life its tank would not take: a recipe that asks for one is wrong. */
const refusalsOf = ({ refusals }: Grown): string[] => [
  ...new Set(refusals.map(({ tick, type, message }) => `day ${dayOf(tick)}, ${type} refused: ${message}`)),
];

/** What parts a recipe's saved tank from the one it grows today. */
function staleness(recipe: Recipe, grown: Grown): string[] {
  const saved = readSaved(recipe.id);
  if (saved === undefined) return ['was never grown'];
  if (saved.stamp !== stampOf(recipe)) return ['was grown from another recipe, or at another state version'];
  const moved = drift(saved.state, JSON.parse(JSON.stringify(grown.state)));
  return moved.length === 0 ? [] : [`grows differently now, in ${moved.length} place(s): ${moved.slice(0, 3).join('; ')}`];
}

/** Grows a recipe, to save it or to hold it against the one saved, and answers what was done and what is wrong. */
export function growOne(recipe: Recipe, checking: boolean): { done: string; faults: string[] } {
  const grown = growPreset(recipe);
  const refusals = refusalsOf(grown);
  if (checking) return { done: 'as saved', faults: [...staleness(recipe, grown), ...refusals] };
  return refusals.length > 0
    ? { done: 'not saved', faults: refusals }
    : { done: `${(save(recipe, grown.state) / 1024).toFixed(0)} KB`, faults: [] };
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
    const { done, faults } = growOne(recipe, checking);
    const told = faults.length > 0 ? faults.join('\n  ') : done;
    if (faults.length > 0) failed++;
    out(`${recipe.id.padEnd(18)}${`${recipe.age} d`.padStart(6)}${((performance.now() - from) / 1000).toFixed(1).padStart(7)} s  ${told}`);
  }
  out(`${recipes.length} tanks in ${((performance.now() - started) / 1000).toFixed(1)} s`);
  if (failed > 0) {
    throw new Error(`${failed} tank(s) ${checking ? 'out of date, or refusing their recipe. Run "npm run presets"' : 'refuse their recipe'}.`);
  }
}

if (invokedDirectly(import.meta.url)) {
  try {
    presetsCommand(process.argv.slice(2));
  } catch (err) {
    process.stderr.write(`${(err as Error).message}\n`);
    process.exit(1);
  }
}
