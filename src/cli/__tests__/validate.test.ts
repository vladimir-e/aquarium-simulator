import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, describe, it, expect, vi } from 'vitest';
import { READINGS } from '../../readings/index.js';
import { PRESETS } from '../../presets/authoring.js';
import { createSimulation, unmoved } from '../../simulation/index.js';
import { stock, times } from '../../simulation/tests/stocking.js';
import { hours, historyOver } from './history.js';
import { TABLE, type Grade, type TableId } from '../scenarios/readings.js';
import type { Cell } from '../scenarios/run.js';
import { SETUPS, findSetup, setup } from '../scenarios/setups.js';
import { CASE_IDS, CHECK_INS, OPEN_READINGS, runCase } from '../validate/cases.js';
import type { Open } from '../validate/check.js';
import { parseValidateArgs, validateCommand } from '../validate/command.js';
import { lifeOf, wrongInRun } from '../validate/life.js';
import { tankOutcome, wrongInCase, type Finding, type OpenReadings, type Outcome, type StoryOutcome, type TankOutcome } from '../validate/outcome.js';
import { runCases } from '../validate/pool.js';
import { renderReport } from '../validate/report.js';
import { STORIES } from '../validate/stories.js';
import { first, fixed, hasFallen, lastMonth, levelsOff, on, onEverySeed, percent, says, story, uncut, without } from '../validate/telling.js';

const finding = (fields: Partial<Finding>): Finding => ({ reading: 'NO₃', day: 30, shown: '90.0', grade: 'R', ...fields });

const preset = (...findings: Finding[]): TankOutcome => ({
  kind: 'preset',
  id: 'community',
  counts: CHECK_INS.preset.map(() => ({ G: 20, A: 0, R: 0 })),
  findings,
  checks: [],
  wrong: [],
});

const why = (within = true): Open => ({ asks: 'why?', excuses: '1 g or more', within });

const told = (holds: boolean, open?: Open): StoryOutcome => ({
  kind: 'story',
  id: 'snails',
  tells: 'Snails boom',
  checks: [
    { says: 'they start', holds: true, seen: '1 g' },
    { says: 'they boom', holds, seen: '2 g', open },
  ],
  wrong: [],
});

describe('the case list', () => {
  it('is every preset, every story and every scenario tank that is no preset, each once', () => {
    const presets = PRESETS.map(({ id }) => id);
    const others = SETUPS.filter(({ recipe }) => !(presets as string[]).includes(recipe.id)).map(({ name }) => name);
    expect(CASE_IDS).toEqual([...presets, ...STORIES.map(({ id }) => id), ...others]);
  });

  it('runs whole, or the cases named in its own order, and refuses what it does not know', () => {
    expect(parseValidateArgs([])).toEqual({ ids: CASE_IDS, json: undefined });
    expect(parseValidateArgs(['filter-off', 'bare', '--json=/tmp/v.json'])).toEqual({ ids: ['bare', 'filter-off'], json: '/tmp/v.json' });
    expect(parseValidateArgs(['--json']).json).toBe(true);
    expect(() => parseValidateArgs(['atlantis'])).toThrow(/Unknown case "atlantis"/);
    expect(() => parseValidateArgs(['--days=3'])).toThrow(/--days=3/);
    expect(() => parseValidateArgs(['--json='])).toThrow(/--json=/);
  });
});

describe('the open readings', () => {
  it('are each of a case there is, and excuse more than would answer them', () => {
    for (const [id, readings] of Object.entries(OPEN_READINGS)) {
      expect(CASE_IDS).toContain(id);
      for (const { answered, excused } of Object.values(readings)) {
        expect(excused[0]).toBeLessThanOrEqual(answered[0]);
        expect(excused[1]).toBeGreaterThanOrEqual(answered[1]);
        expect(excused).not.toEqual(answered);
      }
    }
  });
});

describe('what fails a run', () => {
  it('is a red reading, not an amber one nor a red left open', () => {
    expect(wrongInCase(preset(finding({}), finding({ day: 90, grade: 'A' }), finding({ day: 180, open: true })))).toEqual([
      'community: NO₃ red at 90.0 on day 30',
    ]);
  });

  it('is a check that should hold and does not, and not one left open while it stays within what is excused', () => {
    expect(wrongInCase(told(true))).toEqual([]);
    expect(wrongInCase(told(false))).toEqual(['snails: "they boom" is false (2 g)']);
    expect(wrongInCase(told(false, why()))).toEqual([]);
    expect(wrongInCase(told(false, why(false)))).toEqual(['snails: "they boom" is past what its open marker excuses, 1 g or more (2 g)']);
  });

  it('is an open check that has come to hold, of a story or a reading', () => {
    const answered = ['snails: "they boom" is answered, it holds now (2 g): remove its open marker'];
    expect(wrongInCase(told(true, why()))).toEqual(answered);
    expect(wrongInCase({ ...preset(), id: 'snails', checks: told(true, why()).checks })).toEqual(answered);
  });

  it('is another check of a story that has one open', () => {
    const { checks, ...story } = told(false, why());
    expect(wrongInCase({ ...story, checks: [{ ...checks[0]!, holds: false }, checks[1]!] })).toEqual(['snails: "they start" is false (1 g)']);
  });

  it('is anything wrong with the run itself, whatever is open in it', () => {
    expect(wrongInCase({ ...told(false, why()), wrong: ['day 3: feed refused'] })).toEqual(['day 3: feed refused']);
  });
});

describe('a tank’s run graded', () => {
  const opened = stock(createSimulation({ tankCapacity: 100 }, 1), ...times(4, { type: 'addPlant', species: 'anubias' }));
  const days = [15, 30];
  const run = (cells: Partial<Record<TableId, [number | null, Grade | null][]>>): Parameters<typeof tankOutcome>[1] => ({
    setup: findSetup('nano'),
    opened,
    ended: opened,
    refusals: [],
    faults: [],
    days,
    cells: Object.fromEntries(
      TABLE.map(({ id }) => [id, (cells[id] ?? days.map(() => [null, null])).map(([value, grade]): Cell => ({ value, grade } as Cell))])
    ) as Record<TableId, Cell[]>,
  });
  const graded = (cells: Parameters<typeof run>[0], open: OpenReadings = {}): TankOutcome => tankOutcome('scenario', run(cells), open);
  const cover = { cover: { asks: 'too fast?', answered: [0.3, 1.5], excused: [0.3, 2.5] } } as const;
  const wrong = (cells: Parameters<typeof run>[0], open?: OpenReadings): string[] => wrongInCase(graded(cells, open));

  it('counts its readings by grade at each check-in, and finds those off green', () => {
    const { counts, findings } = graded({ no3: [[10, 'G'], [90, 'R']], temp: [[84, 'A'], [78, 'G']] });
    expect(counts).toEqual([{ G: 1, A: 1, R: 0 }, { G: 1, A: 0, R: 1 }]);
    expect(findings).toEqual([
      { reading: 'temp', day: 15, shown: '84.0', grade: 'A' },
      { reading: 'NO₃', day: 30, shown: '90.0', grade: 'R' },
    ]);
  });

  it('passes a red left open inside what is excused, and holds every other reading to its band', () => {
    expect(wrong({ cover: [[1, 'G'], [2.1, 'R']] }, cover)).toEqual([]);
    expect(wrong({ cover: [[1, 'G'], [2.1, 'R']], no3: [[10, 'G'], [90, 'R']] }, cover)).toEqual(['nano: NO₃ red at 90.0 on day 30']);
  });

  it('fails one past what is excused, on either side, and one with nothing to read', () => {
    for (const value of [2.6, 0, null]) {
      expect(wrong({ cover: [[2, 'A'], [value, null]] }, cover)).toEqual([expect.stringMatching(/past what its open marker excuses, 0.3 to 2.5/)]);
    }
  });

  it('fails one that reads as it should at every check-in, and not at only some', () => {
    expect(wrong({ cover: [[1, 'G'], [1.4, 'A']] }, cover)).toEqual([expect.stringMatching(/"floor cover at 0.3 to 1.5" is answered.*remove its open marker/)]);
    expect(wrong({ cover: [[1, 'G'], [1.6, 'A']] }, cover)).toEqual([]);
  });

  it('reads one banded as a share of its start as that share', () => {
    const size = { plant_size: { asks: 'lost?', answered: [0.6, Infinity], excused: [0.4, Infinity] } } as const;
    const start = READINGS.plant_size.read(opened);
    expect(wrong({ plant_size: [[start, 'G'], [start / 2, 'A']] }, size)).toEqual([]);
    expect(wrong({ plant_size: [[start, 'G'], [start / 4, 'R']] }, size)).toEqual([expect.stringMatching(/0.4 or more of the start \(d15 1.00, d30 0.25\)/)]);
    expect(wrong({ plant_size: [[start, 'G'], [0.75 * start, 'A']] }, size)).toEqual([expect.stringContaining('is answered')]);
  });

  it('reads the dead as the share of the start they leave', () => {
    const died = { plants_died: { asks: 'lost?', answered: [0.6, Infinity], excused: [0.4, Infinity] } } as const;
    expect(wrong({ plants_died: [[0, 'G'], [2, 'A']] }, died)).toEqual([]);
    expect(wrong({ plants_died: [[0, 'G'], [3, 'R']] }, died)).toEqual([expect.stringMatching(/0.4 or more of the starting plants left after deaths \(d15 1.00, d30 0.25\)/)]);
  });

  it('fails on a chore the tank refused, a stock taken past its bound and a figure off the number line', () => {
    const ended = { ...opened, resources: { ...opened.resources, oxygen: NaN } };
    const overheated = [30, 31].map((hour) => ({ resource: 'temperature' as const, past: 40, bound: 'max' as const, cause: 'heater' as const, tick: opened.tick + hour }));
    const refusals = [{ tick: opened.tick, type: 'dose' as const, message: 'too much' }];
    expect(wrongInRun('nano', { opened, ended, refusals, faults: overheated })).toEqual([
      'nano, day 1: dose refused: too much',
      'nano, day 2: The water taken 40 °C past its warmest by heater, the first of 2 times',
      expect.stringMatching(/no finite number at .*oxygen/),
    ]);
  });
});

describe('a case that throws', () => {
  it('is lost by its own name', () => {
    const fake = (): Outcome => {
      throw new Error('no such tank');
    };
    const outcome = runCase('atlantis', new Map([['atlantis', fake]]));
    expect(wrongInCase(outcome)).toEqual(['atlantis: threw Error: no such tank']);
    expect(renderReport([outcome])).toMatch(/Failed\n {2}atlantis: threw/);
  });
});

describe('a life', () => {
  const LINES = { ammonia: 0.02, nitrite: 0.5, nitrate: 80, co2: 30, oxygen: 3 };
  const OPENED = { tick: 240 };
  const dayIn = (tick: number): number => (tick - OPENED.tick) / 24;
  const over = (days: number, reads: Parameters<typeof historyOver>[1]): ReturnType<typeof lifeOf> =>
    lifeOf(OPENED, LINES, historyOver(hours(OPENED.tick, OPENED.tick + 24 * days - 1), reads));

  it('is read by the days of the run, at 14:00, and by the highest, lowest and mean over a span of them', () => {
    const life = over(10, { tan: (tick) => 5 - Math.abs(dayIn(tick) - 5) });
    expect(life.at('tan', 1)).toBeCloseTo(14 / 24);
    expect(life.peak('tan')).toEqual({ value: 5, day: 6 });
    expect(life.peak('tan', 1, 3).day).toBe(3);
    expect(life.low('tan', 3, 6)).toEqual({ value: 2, day: 3 });
    expect(life.mean('tan', 1, 1)).toBeCloseTo(11.5 / 24);
  });

  it('knows the day the first fish was lost', () => {
    expect(over(10, { fish: (tick) => (dayIn(tick) < 4.5 ? 6 : 5) }).firstLoss).toBe(5);
    expect(over(10, { fish: () => 6 }).firstLoss).toBe(Infinity);
  });

  it('is read at the last sample before a fish was lost, or the last of the run where none was', () => {
    const tan = (tick: number): number => tick - OPENED.tick;
    const lost = over(10, { tan, fish: (tick) => (dayIn(tick) < 4.75 ? 6 : 5) });
    expect(lost.atHour('tan', lost.intactUntil)).toEqual({ value: 113, day: 5 });
    const whole = over(10, { tan, fish: () => 6 });
    expect(whole.atHour('tan', whole.intactUntil)).toEqual({ value: 239, day: 10 });
  });

  it('counts a species by the day, 0 of one the tank never held', () => {
    const history = { ...historyOver(hours(OPENED.tick, OPENED.tick + 23)), alive: { neon_tetra: hours(0, 23) } };
    const life = lifeOf(OPENED, LINES, history);
    expect([life.alive('neon_tetra', 1), life.alive('guppy', 1), life.alive('neon_tetra', 2)]).toEqual([14, 0, NaN]);
  });

  it('has no figure where there was nothing to read, so no comparison with a dry tank’s water holds', () => {
    const history = historyOver(hours(OPENED.tick, OPENED.tick + 24 * 4 - 1), { tan: () => 1 });
    history.readings.tan = history.readings.tan.map((value, i) => (i < 48 ? value : null));
    const life = lifeOf(OPENED, LINES, history);
    expect(life.peak('tan', 1, 2)).toEqual({ value: 1, day: 1 });
    expect([life.at('tan', 4), life.peak('tan').value, life.low('tan').value, life.mean('tan', 2, 3), life.peak('tan', 9).value]).toEqual(Array(5).fill(NaN));
    expect(hasFallen(life.peak('tan', 1, 2), life.at('tan', 4))).toBe(false);
  });

  it('levels off where its last month grew little on the one before, up or down', () => {
    const monthly = (growth: number): number =>
      lastMonth(over(60, { fish: (tick) => (dayIn(tick) < 30 ? 100 : 100 * (1 + growth)) }), 'fish', 60);
    expect(monthly(0.28)).toBeCloseTo(0.28);
    expect([0, 0.05, -0.05, 0.28, -0.28].map((growth) => levelsOff(monthly(growth)))).toEqual([true, true, true, false, false]);
  });
});

describe('what a story is told with', () => {
  it('has a peak fallen at under a quarter of it', () => {
    expect([0.9, 1].map((end) => hasFallen({ value: 4, day: 3 }, end))).toEqual([true, false]);
  });

  it('puts figures in words, with no minus before nothing and a dash for none', () => {
    expect([fixed(-0.001, 2), fixed(-0.5, 1), fixed(NaN, 2), percent(0.284), on({ value: 1.234, day: 3 }, 2, 'ppm')]).toEqual(['0.00', '-0.5', '—', '28 %', '1.23 ppm on day 3']);
    expect([first(4), first(Infinity)]).toEqual(['the first on day 4', 'none died']);
  });

  it('leaves the planting to grow, and the kit off from the first day, in place of what the keeper does', () => {
    const planted = findSetup('high-tech');
    const types = ({ keeper }: typeof planted): string[] => keeper.schedule.map(({ action }) => action.type);
    expect(types(planted)).toEqual(expect.arrayContaining(['trimPlants', 'thinPlanting']));
    expect(types(uncut(planted))).toEqual(types(planted).filter((type) => type !== 'trimPlants' && type !== 'thinPlanting'));
    expect(without('light', planted).keeper.schedule).toContainEqual({ on: 1, action: { type: 'setDevice', device: 'light', settings: { enabled: false } } });
  });

  it('keeps each of its tanks and checks them against each other, what is wrong with any its own', () => {
    const bare = setup('bare', 'an empty tank', PRESETS[0]!);
    const refusing = { ...bare, name: 'refusing', keeper: { schedule: [{ on: 1, action: { type: 'dose', amountMl: 1000 } } as const] } };
    const { checks, wrong } = story({
      id: 'dries',
      tells: 'A tank dries',
      days: 1,
      tanks: { bare, refusing },
      check: (lives) => [says('it dries', lives.bare.at('level', 1) < 100, 'less')],
    }).tell();
    expect(checks).toEqual([{ says: 'it dries', holds: true, seen: 'less' }]);
    expect(wrong).toEqual([expect.stringMatching(/^refusing, day 1: dose refused/)]);
  });

  it('is told on as many draws of its tanks as it asks, its own first, each check of them all', () => {
    const seen: number[] = [];
    const { checks } = story({
      id: 'draws',
      tells: 'A tank is drawn again',
      days: 1,
      seeds: 3,
      tanks: { bare: { ...setup('bare', 'an empty tank', PRESETS[0]!), befalls: (tank) => (seen.push(tank.rng.seed), unmoved(tank)) } },
      check: () => [says('it stands', true, 'so')],
    }).tell();
    expect(new Set(seen).size).toBe(3);
    expect(checks).toEqual([{ says: 'it stands', holds: true, seen: 'so; it holds on 3 of 3 seeds' }]);
  });

  it('holds on every seed or not at all, showing the worst it came to, and is excused only where each miss is', () => {
    const [yes, near, far] = [says('they live', true, '9', why()), says('they live', false, '4', why()), says('they live', false, '0', why(false))];
    expect(onEverySeed([yes, yes])).toMatchObject({ holds: true, seen: '9; it holds on 2 of 2 seeds' });
    expect(onEverySeed([yes, near])).toMatchObject({ holds: false, seen: '4; it holds on 1 of 2 seeds', open: { within: true } });
    expect(onEverySeed([yes, near, far])).toMatchObject({ holds: false, seen: '0; it holds on 1 of 3 seeds', open: { within: false } });
    expect(onEverySeed([says('they live', false, '4')]).open).toBeUndefined();
  });
});

describe('the command', () => {
  const printed: string[] = [];
  const validate = (argv: string[], ...outcomes: Outcome[]): Promise<boolean> => {
    printed.length = 0;
    vi.spyOn(process.stdout, 'write').mockImplementation((text) => printed.push(String(text)) > 0);
    return validateCommand(argv, () => Promise.resolve(outcomes));
  };
  afterEach(() => vi.restoreAllMocks());

  it('answers whether all that should hold did, and says how many did not', async () => {
    expect(await validate(['bare'], told(true))).toBe(true);
    expect(printed.join('')).toContain('all that should hold does');
    expect(await validate(['bare'], told(false))).toBe(false);
    expect(printed.join('')).toContain('1 failed');
  });

  it('prints the same as JSON, or writes it to a file beside the report', async () => {
    await validate(['--json'], told(false));
    expect(JSON.parse(printed.join(''))).toMatchObject({ failed: ['snails: "they boom" is false (2 g)'], outcomes: [{ id: 'snails' }] });

    const dir = mkdtempSync(join(tmpdir(), 'validate-json-'));
    await validate([`--json=${join(dir, 'v.json')}`], told(true));
    expect(printed.join('')).toContain('Stories');
    expect(JSON.parse(readFileSync(join(dir, 'v.json'), 'utf8'))).toMatchObject({ failed: [] });
    rmSync(dir, { recursive: true });
  });
});

describe('the pool', () => {
  const dir = mkdtempSync(join(tmpdir(), 'validate-pool-'));
  const worker = join(dir, 'worker.mjs');
  writeFileSync(
    worker,
    `process.on('message', (id) => {
      if (id === 'hangs') for (;;);
      if (id === 'dies') process.exit(1);
      process.send({ kind: 'lost', id, wrong: [] });
    });`
  );
  afterAll(() => rmSync(dir, { recursive: true }));

  it('loses a case that hangs or dies by name, and no other', async () => {
    const ids = ['a', 'hangs', 'dies', ...Array.from({ length: 40 }, (_, i) => `b${i}`)];
    const outcomes = await runCases(ids, { worker, limitSeconds: 1 });
    expect(outcomes.map(({ id }) => id)).toEqual(ids);
    expect(outcomes.flatMap(wrongInCase)).toEqual(['hangs: did not finish in 1 s', 'dies: its process died']);
  });
});

describe('the report', () => {
  it('names what is open with its question and how far it is excused, and what failed', () => {
    const text = renderReport([preset(finding({ open: true })), told(false, why()), { ...told(false), id: 'shrimp' }]);
    expect(text).toContain('d30 90.0 R   (open)');
    expect(text).toMatch(/Open\n {2}snails: why\?\n.*they boom \(2 g\)\n.*excused: 1 g or more/);
    expect(text).toMatch(/Failed\n {2}shrimp: "they boom" is false/);
  });

  it('lists an answered question as a failure, not as open', () => {
    const text = renderReport([told(true, why())]);
    expect(text).not.toMatch(/^Open$/m);
    expect(text).toMatch(/Failed\n {2}snails: "they boom" is answered/);
  });
});
