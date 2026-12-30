import { readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { dayOf } from '../../keeper/index.js';
import { DEFAULT_CONFIG } from '../../simulation/config/index.js';
import { alertLines } from '../../simulation/livestock/tolerance.js';
import { renderDiff, type Snapshot } from './diff.js';
import { flagOf } from './schedule-flags.js';
import { TABLE, bandOf, labelOf, type Band, type TableReading } from './readings.js';
import { renderHourly, renderTable, toJson } from './report.js';
import { runScenario, type ScenarioResult } from './run.js';
import { SETUPS, findSetup, type Setup } from './setups.js';
import { applyTweaks, parseTweak, TWEAK_FLAGS, warn, type Tweak } from './tweaks.js';

export const SCENARIO_FLAGS = ['days', 'json', 'diff', 'trace', 'bands', ...TWEAK_FLAGS];

interface ScenarioArgs {
  setups: Setup[];
  days: number;
  json: string | true | undefined;
  diff: string | undefined;
  traceDay: number | undefined;
  bands: boolean;
  tweaks: Tweak[];
}

function wholeDays(raw: string, flag: string): number {
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) throw new Error(`--${flag} takes whole days ≥ 1, got "${raw}".`);
  return value;
}

export function parseScenarioArgs(argv: string[]): ScenarioArgs {
  const args: ScenarioArgs = {
    setups: [],
    days: 90,
    json: undefined,
    diff: undefined,
    traceDay: undefined,
    bands: false,
    tweaks: [],
  };
  for (const arg of argv) {
    if (!arg.startsWith('--')) {
      const setup = findSetup(arg);
      if (args.setups.includes(setup)) throw new Error(`Setup "${arg}" is named twice.`);
      args.setups.push(setup);
      continue;
    }
    const eq = arg.indexOf('=');
    const flag = eq > 0 ? arg.slice(2, eq) : arg.slice(2);
    const value = eq > 0 ? arg.slice(eq + 1) : undefined;
    if (flag === 'days') args.days = wholeDays(value ?? '', flag);
    else if (flag === 'trace') args.traceDay = wholeDays(value ?? '', flag);
    else if (flag === 'json') {
      if (value === '') throw new Error('--json= needs a file name; bare --json prints to stdout.');
      args.json = value ?? true;
    } else if (flag === 'diff') {
      if (!value) throw new Error('--diff= needs a baseline written by --json=<file>.');
      args.diff = value;
    } else if (flag === 'bands') args.bands = true;
    else args.tweaks.push(parseTweak(flag, value));
  }
  if (args.diff !== undefined && args.json === true) throw new Error('--diff prints its own report; use --json=<file>.');
  return args;
}

function renderBands(setups: Setup[]): string {
  const range = ([lo, hi]: readonly [number, number]): string => `${lo}–${hi === Infinity ? '∞' : hi}`;
  const line = (r: TableReading, band: Band): string =>
    `${labelOf(r).padEnd(14)} G ${range(band.green)}  A ${range(band.amber)}${r.ofStart ? ' (× start)' : ''}  — ${band.why}`;
  const unstocked = alertLines({ fish: [], colonies: [] });
  const defaults = TABLE.flatMap((r) => {
    const band = bandOf(r, unstocked);
    return band === undefined ? [] : [line(r, band)];
  });
  const overrides = setups.flatMap((setup) => {
    const lines = TABLE.flatMap((r) => {
      const band = setup.bands?.[r.id];
      return band === undefined ? [] : [line(r, band)];
    });
    return lines.length === 0 ? [] : [[`${setup.name} overrides`, ...lines].join('\n')];
  });
  return [defaults.join('\n'), ...overrides].join('\n\n');
}

/** A line a chore the tank refused, by the first day it did, on the run's days or the life's where it was still being grown. */
export function refusalsOf(label: string, { opened, refusals }: Pick<ScenarioResult, 'opened' | 'refusals'>): string[] {
  const first = refusals.filter(({ type }, i) => refusals.findIndex((other) => other.type === type) === i);
  return first.map(({ tick, type, message }) => {
    const when = tick < opened.tick ? `day ${dayOf(tick)} of its life` : `day ${dayOf(tick - opened.tick)}`;
    return `${label}, ${when}: ${type} refused: ${message}`;
  });
}

export function scenariosCommand(argv: string[]): void {
  const out = (text: string): void => {
    process.stdout.write(text);
  };
  const args = parseScenarioArgs(argv);
  if (args.bands) {
    out(renderBands(args.setups.length > 0 ? args.setups : SETUPS) + '\n');
    return;
  }

  const tanks = (args.setups.length > 0 ? args.setups : SETUPS).map((base) => ({
    label: [base.name, ...args.tweaks.map((t) => t.text)].join(' '),
    ...applyTweaks({ setup: base, config: DEFAULT_CONFIG }, args.tweaks),
  }));
  const missed = new Set(
    tanks
      .flatMap(({ setup }) => setup.keeper.schedule)
      .flatMap((entry) => ('on' in entry && entry.on >= args.days ? [{ flag: flagOf(entry), day: entry.on }] : []))
      .map(({ flag, day }) => `--${flag} on day ${day} falls after the last reading of a ${args.days}-day run.`)
  );
  missed.forEach((text) => warn(text));

  const started = performance.now();
  const results = tanks.map(({ label, setup, config }) => ({
    label,
    result: runScenario(setup, { days: args.days, config, traceDay: args.traceDay }),
  }));
  const seconds = (performance.now() - started) / 1000;

  for (const { label, result } of results) refusalsOf(label, result).forEach((text) => warn(text));

  if (args.json === true) {
    out(toJson(results));
    return;
  }
  const baseline = args.diff === undefined ? undefined : (JSON.parse(readFileSync(args.diff, 'utf8')) as Snapshot);
  if (typeof args.json === 'string') writeFileSync(args.json, toJson(results), 'utf8');
  if (baseline !== undefined) {
    out(renderDiff(baseline, JSON.parse(toJson(results)) as Snapshot) + '\n');
    return;
  }

  const color = process.stdout.isTTY === true && process.env.NO_COLOR === undefined;
  for (const { label, result } of results) {
    out(renderTable(result, { color, label }) + '\n\n');
    if (args.traceDay !== undefined) out(renderHourly(result.trace, args.traceDay) + '\n\n');
  }
  out(`${results.length} setup${results.length === 1 ? '' : 's'} × ${args.days} d in ${seconds.toFixed(1)} s\n`);
}
