import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, it, expect } from 'vitest';
import { BARE, PRESETS } from '../../presets/authoring.js';
import { DEFAULT_CONFIG } from '../../simulation/config/index.js';
import { SETUPS, setup } from '../scenarios/setups.js';
import { CASE_IDS, CHECK_INS, OPEN_READINGS, faultsOf, type Finding, type StoryOutcome, type TankOutcome } from '../validate/cases.js';
import type { Open } from '../validate/check.js';
import { parseValidateArgs } from '../validate/command.js';
import { live } from '../validate/life.js';
import { runCases } from '../validate/pool.js';
import { renderReport } from '../validate/report.js';
import { STORIES } from '../validate/stories.js';

const finding = (fields: Partial<Finding>): Finding => ({ reading: 'NO₃', day: 30, shown: '90.0', grade: 'R', ...fields });

const preset = (...findings: Finding[]): TankOutcome => ({
  kind: 'preset',
  id: 'community',
  counts: CHECK_INS.preset.map(() => ({ G: 20, A: 0, R: 0 })),
  findings,
  checks: [],
  faults: [],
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
  faults: [],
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
    expect(faultsOf(preset(finding({}), finding({ day: 90, grade: 'A' }), finding({ day: 180, open: true })))).toEqual([
      'community: NO₃ red at 90.0 on day 30',
    ]);
  });

  it('is a check that should hold and does not, and not one left open while it stays within what is excused', () => {
    expect(faultsOf(told(true))).toEqual([]);
    expect(faultsOf(told(false))).toEqual(['snails: "they boom" is false (2 g)']);
    expect(faultsOf(told(false, why()))).toEqual([]);
    expect(faultsOf(told(false, why(false)))).toEqual(['snails: "they boom" is past what its open marker excuses, 1 g or more (2 g)']);
  });

  it('is an open check that has come to hold, of a story or a reading', () => {
    const answered = ['snails: "they boom" is answered, it holds now (2 g): remove its open marker'];
    expect(faultsOf(told(true, why()))).toEqual(answered);
    expect(faultsOf({ ...preset(), id: 'snails', checks: told(true, why()).checks })).toEqual(answered);
  });

  it('is another check of a story that has one open', () => {
    const { checks, ...story } = told(false, why());
    expect(faultsOf({ ...story, checks: [{ ...checks[0]!, holds: false }, checks[1]!] })).toEqual(['snails: "they start" is false (1 g)']);
  });

  it('is any fault of the run itself, whatever is open in it', () => {
    expect(faultsOf({ ...told(false, why()), faults: ['day 3: feed refused'] })).toEqual(['day 3: feed refused']);
  });
});

describe('a life', () => {
  it('has no figure for a tank dried out, so nothing said of its water holds', () => {
    const { life } = live(setup('bare', 'nobody tops it up', BARE), 200, 24, DEFAULT_CONFIG);
    expect(life.at('kh', 1)).toBeGreaterThan(0);
    expect(life.at('level', 200)).toBe(0);
    expect([life.at('tan', 200), life.peak('tan').value, life.low('tan', 190).value, life.mean('tan', 1, 200)]).toEqual([NaN, NaN, NaN, NaN]);
    expect(life.firstLoss).toBe(Infinity);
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
      process.send({ kind: 'lost', id, faults: [] });
    });`
  );
  afterAll(() => rmSync(dir, { recursive: true }));

  it('loses a case that hangs or dies by name, and no other', async () => {
    const ids = ['a', 'hangs', 'dies', ...Array.from({ length: 40 }, (_, i) => `b${i}`)];
    const outcomes = await runCases(ids, { worker, limitSeconds: 1 });
    expect(outcomes.map(({ id }) => id)).toEqual(ids);
    expect(outcomes.flatMap(faultsOf)).toEqual(['hangs: did not finish in 1 s', 'dies: its process died']);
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
