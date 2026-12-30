import { describe, it, expect } from 'vitest';
import { DEFAULT_CONFIG } from '../../simulation/index.js';
import { PRESETS } from '../../presets/index.js';
import { CACHED_RECIPES, openGrown, readSaved, stampOf } from '../presets/cache.js';
import { growOne, presetsCommand } from '../presets/command.js';
import { drift } from '../presets/drift.js';

const [bare] = PRESETS;

describe('the saved tanks', () => {
  it.each(CACHED_RECIPES.map((recipe) => [recipe.id, recipe] as const))('hold %s as its recipe and the engine stand', (id, recipe) => {
    expect(readSaved(id)?.stamp, `${id} is out of date: run npm run presets`).toBe(stampOf(recipe));
  });

  it('are saved under ids of their own', () => {
    expect(new Set(CACHED_RECIPES.map(({ id }) => id)).size).toBe(CACHED_RECIPES.length);
  });
});

describe('a stamp', () => {
  it('moves with whatever the tank grew from', () => {
    const { nutrients } = DEFAULT_CONFIG;
    const stamps = [
      stampOf(bare!),
      stampOf({ ...bare!, tank: { ...bare!.tank, tapKh: 9 } }),
      stampOf({ ...bare!, life: [{ on: 1, action: { type: 'topOff' } }] }),
      stampOf({ ...bare!, age: 1 }),
      stampOf({ ...bare!, rngSeed: 2 }),
      stampOf(bare!, { ...DEFAULT_CONFIG, nutrients: { ...nutrients, rootTab: { ...nutrients.rootTab, iron: 99 } } }),
    ];
    expect(new Set(stamps).size).toBe(stamps.length);
  });

  it('stays through a new name, and a new keeper to hand over to', () => {
    expect(stampOf({ ...bare!, name: 'Empty', blurb: '', keeper: { schedule: [], hour: 8 } })).toBe(stampOf(bare!));
  });
});

describe('openGrown', () => {
  it('reads the saved tank, and grows one the saved tank is not of', () => {
    expect(openGrown(bare!, DEFAULT_CONFIG).state).toEqual(readSaved('bare')!.state);
    expect(openGrown({ ...bare!, age: 1 }, DEFAULT_CONFIG).state.tick).toBe(24);
  });
});

describe('drift', () => {
  it('names every path two tanks part at', () => {
    expect(drift({ a: 1, b: [{ c: 'x' }], d: null }, { a: 2, b: [{ c: 'y' }], e: 0 })).toEqual([
      'a: 1 → 2',
      'b.0.c: "x" → "y"',
      'd: null → undefined',
      'e: undefined → 0',
    ]);
  });

  it('lets the last bits of a float go, and nothing more', () => {
    expect(drift(0.1 + 0.2, 0.3)).toEqual([]);
    expect(drift(1e-12, 0)).not.toEqual(drift(0, 0));
    expect(drift(100, 100.000001)).toHaveLength(1);
  });
});

describe('the presets command', () => {
  it('faults a recipe whose life asks for what its tank refuses, saving or checking', () => {
    const refusing = { ...bare!, age: 1, life: [{ on: 1, action: { type: 'dose', amountMl: 1000 } } as const] };
    for (const checking of [false, true]) expect(growOne(refusing, checking).faults).toContainEqual(expect.stringMatching(/^day 1, dose refused/));
    expect(readSaved('bare')!.state.tick).toBe(0);
  });

  it('refuses a flag or a recipe it does not know', () => {
    expect(() => presetsCommand(['--grow'])).toThrow(/--check/);
    expect(() => presetsCommand(['atlantis'])).toThrow(/Unknown recipe/);
  });
});
