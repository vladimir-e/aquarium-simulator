import { performance } from 'node:perf_hooks';
import { dayOf } from '../../keeper/index.js';
import { growPreset, type Grown, type Recipe } from '../../presets/authoring.js';
import { invokedDirectly } from '../entry.js';
import { faultLines } from '../scenarios/run.js';
import { CACHED_RECIPES, driftFrom, dropSourcesStamp, readSaved, save, sourcesStand, stampOf, stampSources } from './cache.js';

const out = (text: string): void => {
  process.stdout.write(`${text}\n`);
};

function pick(ids: string[], shelf: readonly Recipe[]): readonly Recipe[] {
  const unknown = ids.filter((id) => !shelf.some((recipe) => recipe.id === id));
  if (unknown.length > 0) {
    throw new Error(`Unknown recipe ${unknown.join(', ')}. Known: ${shelf.map(({ id }) => id).join(', ')}`);
  }
  return ids.length === 0 ? shelf : shelf.filter(({ id }) => ids.includes(id));
}

/** The chores of a life its tank would not take, for which the recipe is wrong, and what it asked of a stock past its bound, for which the engine is. */
export const wrongIn = ({ refusals, faults }: Pick<Grown, 'refusals' | 'faults'>): string[] => [
  ...new Set(refusals.map(({ tick, type, message }) => `day ${dayOf(tick)}, ${type} refused: ${message}`)),
  ...faultLines(faults, (tick) => `day ${dayOf(tick)}`),
];

/** What parts a recipe's saved tank from the one it grows today. */
function staleness(recipe: Recipe, grown: Grown, src?: string): string[] {
  const saved = readSaved(recipe.id, src);
  if (saved === undefined) return ['was never grown'];
  if (saved.stamp !== stampOf(recipe)) return ['was saved for another recipe or state version'];
  const moved = driftFrom(saved, grown.state);
  return moved.length === 0 ? [] : [`grows differently now, in ${moved.length} place(s): ${moved.slice(0, 3).join('; ')}`];
}

/** Grows a recipe, to save it or to hold it against the one saved, and answers what was done and what is wrong. */
export function growOne(recipe: Recipe, checking: boolean, src?: string): { done: string; faults: string[] } {
  const grown = growPreset(recipe);
  const wrong = wrongIn(grown);
  if (checking) return { done: 'as saved', faults: [...staleness(recipe, grown, src), ...wrong] };
  return wrong.length > 0
    ? { done: 'not saved', faults: wrong }
    : { done: `${(save(recipe, grown.state, src) / 1024).toFixed(0)} KB`, faults: [] };
}

export function presetsCommand(argv: string[], src?: string, shelf = CACHED_RECIPES): void {
  const flags = argv.filter((arg) => arg.startsWith('--'));
  if (flags.some((flag) => flag !== '--check')) throw new Error(`presets takes --check and recipe ids, got ${flags.join(' ')}.`);
  const checking = flags.length > 0;
  const recipes = pick(argv.filter((arg) => !arg.startsWith('--')), shelf);

  const stood = sourcesStand(src);
  // Dropped before the first tank is saved, so a run that stops half way leaves no stamp a mixed shelf could be trusted by.
  if (!stood && !checking) dropSourcesStamp(src);

  const started = performance.now();
  let failed = 0;
  for (const recipe of recipes) {
    const from = performance.now();
    const { done, faults } = growOne(recipe, checking, src);
    const told = faults.length > 0 ? faults.join('\n  ') : done;
    if (faults.length > 0) failed++;
    out(`${recipe.id.padEnd(18)}${`${recipe.age} d`.padStart(6)}${((performance.now() - from) / 1000).toFixed(1).padStart(7)} s  ${told}`);
  }
  out(`${recipes.length} tanks in ${((performance.now() - started) / 1000).toFixed(1)} s`);
  if (failed > 0) {
    throw new Error(`${failed} tank(s) ${checking ? 'out of date, refusing their recipe or breaking a bound. Run "npm run presets"' : 'refuse their recipe or break a bound'}.`);
  }
  if (stood) return;
  if (checking) throw new Error('The saved tanks are stamped for other sources. Run "npm run presets".');
  if (recipes.length === shelf.length) stampSources(src);
  else out('The other tanks are still of other sources: run "npm run presets" to grow and stamp them all.');
}

if (invokedDirectly(import.meta.url)) {
  try {
    presetsCommand(process.argv.slice(2));
  } catch (err) {
    process.stderr.write(`${(err as Error).message}\n`);
    process.exit(1);
  }
}
