import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import type { DatedFault } from '../../keeper/index.js';
import { PRESETS } from '../../presets/index.js';
import type { Recipe } from '../../presets/authoring.js';
import { ofFood } from '../../simulation/tests/organics.js';
import { CACHED_RECIPES, SOURCES_STAMP, openGrown, readSaved, save, sourcesStand, stampOf, stampSources } from '../presets/cache.js';
import { growOne, presetsCommand, wrongIn } from '../presets/command.js';
import { drift } from '../presets/drift.js';

const [bare] = PRESETS;

describe('the saved tanks', () => {
  it('are of the sources as they stand', () => {
    expect(sourcesStand(), 'the engine has changed since the saved tanks were grown: run npm run presets').toBe(true);
  });

  it.each(CACHED_RECIPES.map((recipe) => [recipe.id, recipe] as const))('hold %s as its recipe stands', (id, recipe) => {
    expect(readSaved(id)?.stamp, `${id} is out of date: run npm run presets`).toBe(stampOf(recipe));
  });

  it('are saved under ids of their own', () => {
    expect(new Set(CACHED_RECIPES.map(({ id }) => id)).size).toBe(CACHED_RECIPES.length);
  });
});

describe('a stamp', () => {
  it('moves with whatever the tank grew from', () => {
    const stamps = [
      stampOf(bare!),
      stampOf({ ...bare!, tank: { ...bare!.tank, tapKh: 9 } }),
      stampOf({ ...bare!, life: [{ on: 1, action: { type: 'topOff' } }] }),
      stampOf({ ...bare!, age: 1 }),
      stampOf({ ...bare!, rngSeed: 2 }),
    ];
    expect(new Set(stamps).size).toBe(stamps.length);
  });

  it('stays through a new name, and a new keeper to hand over to', () => {
    expect(stampOf({ ...bare!, name: 'Empty', blurb: '', keeper: { schedule: [], hour: 8 } })).toBe(stampOf(bare!));
  });
});

describe('on a shelf of its own', () => {
  const CONFLICT = '<<<<<<< HEAD\nours\n=======\ntheirs\n>>>>>>> other\n';
  let src: string;
  const write = (path: string, text: string): void => {
    mkdirSync(dirname(join(src, path)), { recursive: true });
    writeFileSync(join(src, path), text);
  };

  beforeEach(() => {
    src = mkdtempSync(join(tmpdir(), 'presets-'));
    vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(src, { recursive: true, force: true });
  });

  it('a saved tank is opened under its own recipe and sources, and grown under any other', () => {
    const marked = { ...readSaved('bare')!.state, tick: 7 };
    save(bare!, marked, src);
    expect(openGrown(bare!, src).state.tick).toBe(0);

    stampSources(src);
    expect(openGrown(bare!, src).state).toEqual(marked);
    expect(openGrown({ ...bare!, age: 1 }, src).state.tick).toBe(24);

    write(SOURCES_STAMP, CONFLICT);
    expect(openGrown(bare!, src).state.tick).toBe(0);
  });

  it('a tank in conflict is grown over, and read by nothing else', () => {
    write('presets/grown/bare.json', CONFLICT);
    stampSources(src);
    const named = /bare\.json does not parse\. Run "npm run presets"/;
    expect(() => readSaved('bare', src)).toThrow(named);
    expect(() => openGrown(bare!, src)).toThrow(named);
    expect(() => presetsCommand(['bare', '--check'], src)).toThrow(named);

    presetsCommand(['bare'], src);
    expect(readSaved('bare', src)).toEqual(readSaved('bare'));
    expect(sourcesStand(src)).toBe(true);
  });

  it('a tank that grows otherwise is saved over the old one', () => {
    const { state } = readSaved('bare')!;
    save(bare!, { ...state, tick: 7 }, src);
    save(bare!, state, src);
    expect(readSaved('bare', src)!.state).toEqual(state);
  });

  it('growing every tank stamps them', () => {
    presetsCommand([], src, [bare!]);
    expect(sourcesStand(src)).toBe(true);
  });

  it('a recipe refused leaves them unstamped', () => {
    const refusing: Recipe = { ...bare!, age: 1, life: [{ on: 1, action: { type: 'dose', amountMl: 1000 } }] };
    expect(() => presetsCommand([], src, [refusing])).toThrow(/refuse their recipe/);
    expect(existsSync(join(src, SOURCES_STAMP))).toBe(false);
  });

  it('a run that stops part way has dropped the stale stamp', () => {
    write(SOURCES_STAMP, 'stale\n');
    expect(() => presetsCommand([], src, [bare!, { ...bare!, id: 'atlantis' }])).toThrow(/No recipe "atlantis"/);
    expect(readSaved('bare', src)).toBeDefined();
    expect(existsSync(join(src, SOURCES_STAMP))).toBe(false);
  });

  it('a check faults a stale stamp and leaves it where it is', () => {
    save(bare!, readSaved('bare')!.state, src);
    write(SOURCES_STAMP, 'stale\n');
    expect(() => presetsCommand(['--check'], src, [bare!])).toThrow(/other sources/);
    expect(readFileSync(join(src, SOURCES_STAMP), 'utf8')).toBe('stale\n');
  });

  it('growing some of the tanks for other sources leaves none of them stamped', () => {
    write(SOURCES_STAMP, CONFLICT);
    presetsCommand(['bare'], src);
    expect(existsSync(join(src, SOURCES_STAMP))).toBe(false);
    expect(() => presetsCommand(['bare', '--check'], src)).toThrow(/other sources/);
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

  it('faults a life that took a stock past its bound', () => {
    const robbed: DatedFault = { tick: 9, resource: 'food', cause: 'auto-feeder', past: ofFood(-1), bound: 'min' };
    expect(wrongIn({ refusals: [], faults: [robbed] })).toEqual([expect.stringMatching(/^day 1: No 1 g of food there for auto-feeder to take/)]);
  });

  it('refuses a flag or a recipe it does not know', () => {
    expect(() => presetsCommand(['--grow'])).toThrow(/--check/);
    expect(() => presetsCommand(['atlantis'])).toThrow(/Unknown recipe/);
  });
});
