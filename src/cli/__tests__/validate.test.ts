import { describe, it, expect } from 'vitest';
import { PRESETS } from '../../presets/authoring.js';
import { SETUPS } from '../scenarios/setups.js';
import { CASE_IDS, CHECK_INS, faultsOf, type Finding, type StoryOutcome, type TankOutcome } from '../validate/cases.js';
import { parseValidateArgs } from '../validate/command.js';
import { renderReport } from '../validate/report.js';
import { STORIES } from '../validate/stories.js';

const finding = (fields: Partial<Finding>): Finding => ({ reading: 'NO₃', day: 30, shown: '90.0', grade: 'R', ...fields });

const preset = (...findings: Finding[]): TankOutcome => ({
  kind: 'preset',
  id: 'community',
  counts: CHECK_INS.preset.map(() => ({ G: 20, A: 0, R: 0 })),
  findings,
  faults: [],
});

const told = (holds: boolean, open?: string): StoryOutcome => ({
  kind: 'story',
  id: 'snails',
  tells: 'Snails boom',
  open,
  checks: [
    { says: 'they start', holds: true, seen: '1 g' },
    { says: 'they boom', holds, seen: '2 g' },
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

describe('what fails a run', () => {
  it('is a red reading, not an amber one nor a red left open', () => {
    expect(faultsOf(preset(finding({}), finding({ day: 90, grade: 'A' }), finding({ day: 180, open: 'why?' })))).toEqual([
      'community: NO₃ red at 90.0 on day 30',
    ]);
  });

  it('is a story that should hold and does not, and not one left open', () => {
    expect(faultsOf(told(true))).toEqual([]);
    expect(faultsOf(told(false))).toEqual(['snails: "they boom" is false (2 g)']);
    expect(faultsOf(told(false, 'why?'))).toEqual([]);
  });

  it('is any fault of the run itself, however open its story', () => {
    expect(faultsOf({ ...told(false, 'why?'), faults: ['day 3: feed refused'] })).toEqual(['day 3: feed refused']);
  });
});

describe('the report', () => {
  it('names what is open with its question, and what failed', () => {
    const text = renderReport([preset(finding({ open: 'too much food?' })), told(false)]);
    expect(text).toContain('d30 90.0 R   (open)');
    expect(text).toMatch(/Open\n {2}community, NO₃: too much food\?/);
    expect(text).toMatch(/Failed\n {2}snails: "they boom" is false/);
  });

  it('says of an open story that reads true that it can be held to it', () => {
    expect(renderReport([told(true, 'why?')])).toMatch(/Open\n {2}snails: reads true now/);
  });
});
