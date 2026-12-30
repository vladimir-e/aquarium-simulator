import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import { scenariosCommand } from '../scenarios/command.js';
import { renderDiff, type Snapshot } from '../scenarios/diff.js';

const snapshot = (label: string, no3: number | null, grade: 'G' | 'A' | 'R' | null = 'G'): Snapshot => ({
  [label]: { no3: { d90: no3 === null || grade === null ? no3 : [no3, grade] } },
});

describe('renderDiff', () => {
  it('says no change when nothing moved past display rounding and 5 %', () => {
    expect(renderDiff(snapshot('nano', 20), snapshot('nano', 20.5))).toBe('no change');
  });

  it('shows a grade change even on a small move', () => {
    expect(renderDiff(snapshot('nano', 40), snapshot('nano', 40.1, 'A'))).toContain('d90 40.0 G → 40.1 A');
  });

  it('shows a big move within a grade, under the tweaked label', () => {
    const report = renderDiff(snapshot('nano', 10), snapshot('nano --feed=1g', 20));
    expect(report).toMatch(/^nano --feed=1g\n {2}NO₃ +d90 10\.0 G → 20\.0 G$/);
  });

  it('shows a reading going blank', () => {
    expect(renderDiff(snapshot('nano', 10), snapshot('nano', null))).toContain('10.0 G → —');
  });

  it('flags a setup the baseline lacks', () => {
    expect(renderDiff(snapshot('nano', 10), snapshot('cold', 10))).toContain('not in the baseline');
  });

  it('reports sample days the baseline never reached', () => {
    const after: Snapshot = { nano: { no3: { d90: [10, 'G'], d300: [12, 'G'] } } };
    expect(renderDiff(snapshot('nano', 10), after)).toBe('nano\n  d300: not in the baseline');
  });

  it('reports baseline days this run never reached', () => {
    const before: Snapshot = { nano: { no3: { d90: [10, 'G'], d300: [12, 'G'] } } };
    expect(renderDiff(before, snapshot('nano', 10))).toBe('nano\n  d300: not in this run');
  });

  it('shows a move of more than 5 % on the final day', () => {
    const before: Snapshot = { pair: { fish: { d90: [57, 'G'], d300: [186, 'A'] } } };
    const after: Snapshot = { pair: { fish: { d90: [57, 'G'], d300: [169, 'A'] } } };
    expect(renderDiff(before, after)).toContain('d300 186 A → 169 A');
  });

  it('shows any change in a species’ count, one missing from a run counting 0', () => {
    const before: Snapshot = { nano: { 'alive.neon_tetra': { d1: 60, d90: 60 }, 'alive.anubias': { d1: 2, d90: 2 } } };
    const after: Snapshot = { nano: { 'alive.neon_tetra': { d1: 60, d90: 59 } } };
    expect(renderDiff(before, after)).toBe('nano\n  alive neon tetra d90 60 → 59\n  alive anubias    d1 2 → 0   d90 2 → 0');
  });

  it('leaves counts out against a baseline that holds none, and reads an empty setup’s as 0 in one that does', () => {
    const uncounted: Snapshot = { pair: { no3: { d90: 1 } } };
    const stocked: Snapshot = { pair: { no3: { d90: 1 }, 'alive.guppy': { d90: 2 } } };
    expect(renderDiff(uncounted, stocked)).toBe('no change');
    expect(renderDiff({ ...uncounted, nano: { 'alive.betta': { d90: 1 } } }, stocked)).toBe('pair\n  alive guppy d90 0 → 2');
  });
});

describe('--diff against the file --json overwrites', () => {
  it('compares with the old baseline, then writes the new one', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'scenarios-')), 'nano.json');
    writeFileSync(file, JSON.stringify({ nano: { temp: { d1: [0, 'R'] } } }));
    const stdout = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    try {
      scenariosCommand(['nano', '--days=1', `--json=${file}`, `--diff=${file}`]);
      expect(stdout.mock.calls.map(([text]) => String(text)).join('')).toMatch(/^nano\n {2}temp +d1 0\.0 R → /);
    } finally {
      stdout.mockRestore();
    }
    expect((JSON.parse(readFileSync(file, 'utf8')) as Snapshot).nano!.temp!.d1).not.toEqual([0, 'R']);
  });
});

describe('a one-off set past the last reading', () => {
  const warned = (...argv: string[]): string[] => {
    const stdout = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    try {
      scenariosCommand(argv);
      return stderr.mock.calls.map(([text]) => String(text));
    } finally {
      stdout.mockRestore();
      stderr.mockRestore();
    }
  };

  it('warns once however many setups it misses, whatever the chore', () => {
    for (const [flag, value] of [
      ['media-swap', '95'],
      ['filter-clean', '95:tap'],
      ['ammonia', '95:2ppm'],
      ['filter-off', '95:12'],
      ['blackout', '95:5'],
      ['rescue', '95:50%:5'],
      ['rescape', '95'],
      ['heater-off', '95'],
    ]) {
      expect(warned('nano', 'low-tech', '--days=1', `--${flag}=${value}`)).toEqual([
        `warning: --${flag} on day 95 falls after the last reading of a 1-day run.\n`,
      ]);
    }
  });

  it('says nothing of one the run reaches, nor of a chore on a period', () => {
    expect(warned('nano', '--days=2', '--media-swap=1', '--filter-clean=4w:tank')).toEqual([]);
  });
});
