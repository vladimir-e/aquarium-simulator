import { TABLE, labelOf, type Grade } from './readings.js';
import { ALIVE } from './report.js';

type Sample = number | null | [number, Grade];

type Readings = Record<string, Record<string, Sample>>;

export type Snapshot = Record<string, Readings>;

const MEANINGFUL_SHARE = 0.05;

const setupName = (label: string): string => label.split(' ')[0]!;

const sampleDays = (readings: Readings): Set<string> =>
  new Set(Object.values(readings).flatMap((byDay) => Object.keys(byDay)));

function split(sample: Sample | undefined): { value: number | null; grade: Grade | null } {
  if (Array.isArray(sample)) return { value: sample[0], grade: sample[1] };
  return { value: sample ?? null, grade: null };
}

function moved(before: number | null, after: number | null, digits: number): boolean {
  if (before === null || after === null) return before !== after;
  const delta = Math.abs(after - before);
  return Math.round(delta * 10 ** digits) >= 1 && delta > MEANINGFUL_SHARE * Math.abs(before);
}

function show({ value, grade }: { value: number | null; grade: Grade | null }, digits: number): string {
  if (value === null) return '—';
  return grade === null ? value.toFixed(digits) : `${value.toFixed(digits)} ${grade}`;
}

interface Row {
  label: string;
  changes: string[];
}

function readingRows(before: Readings, after: Readings, days: readonly string[]): Row[] {
  return TABLE.map(({ id, digits }) => ({
    label: labelOf({ id }),
    changes: days.flatMap((day) => {
      const [was, is] = [before[id]?.[day], after[id]?.[day]];
      if (was === undefined || is === undefined) return [];
      const [from, to] = [split(was), split(is)];
      if (from.grade === to.grade && !moved(from.value, to.value, digits)) return [];
      return [`${day} ${show(from, digits)} → ${show(to, digits)}`];
    }),
  }));
}

const aliveKeys = (readings: Readings): string[] => Object.keys(readings).filter((key) => key.startsWith(ALIVE));

/** Every species either run held; one a run never held counts 0. */
function aliveRows(before: Readings, after: Readings, days: readonly string[]): Row[] {
  return [...new Set([...aliveKeys(before), ...aliveKeys(after)])].map((key) => ({
    label: `alive ${key.slice(ALIVE.length).replaceAll('_', ' ')}`,
    changes: days.flatMap((day) => {
      const [from, to] = [before, after].map((readings) => split(readings[key]?.[day]).value ?? 0);
      return from === to ? [] : [`${day} ${from} → ${to}`];
    }),
  }));
}

function renderRows(rows: Row[]): string[] {
  const changed = rows.filter(({ changes }) => changes.length > 0);
  const width = Math.max(...changed.map(({ label }) => label.length));
  return changed.map(({ label, changes }) => `  ${label.padEnd(width)} ${changes.join('   ')}`);
}

export function renderDiff(before: Snapshot, after: Snapshot): string {
  const baseline = new Map(Object.entries(before).map(([label, readings]) => [setupName(label), readings]));
  const baselineCounts = Object.values(before).some((readings) => aliveKeys(readings).length > 0);
  const groups = Object.entries(after).flatMap(([label, readings]) => {
    const old = baseline.get(setupName(label));
    if (old === undefined) return [`${label}\n  not in the baseline`];
    const baselineDays = sampleDays(old);
    const runDays = sampleDays(readings);
    const shared = [...runDays].filter((day) => baselineDays.has(day));
    const unseen = [...runDays].filter((day) => !baselineDays.has(day));
    const unrun = [...baselineDays].filter((day) => !runDays.has(day));
    const lines = renderRows([
      ...readingRows(old, readings, shared),
      ...(baselineCounts ? aliveRows(old, readings, shared) : []),
    ]);
    if (unseen.length > 0) lines.push(`  ${unseen.join(' ')}: not in the baseline`);
    if (unrun.length > 0) lines.push(`  ${unrun.join(' ')}: not in this run`);
    return lines.length === 0 ? [] : [[label, ...lines].join('\n')];
  });
  return groups.length === 0 ? 'no change' : groups.join('\n\n');
}
