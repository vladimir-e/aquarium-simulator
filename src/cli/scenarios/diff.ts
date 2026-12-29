import { READINGS, type Grade } from './readings.js';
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

/** Every species whose count moved on a day both runs sampled; one a run never held counts 0. */
function aliveLines(before: Readings, after: Readings): string[] {
  const baselineDays = sampleDays(before);
  const days = [...sampleDays(after)].filter((day) => baselineDays.has(day));
  const keys = new Set([...Object.keys(before), ...Object.keys(after)].filter((key) => key.startsWith(ALIVE)));
  return [...keys].flatMap((key) => {
    const counted = (readings: Readings, day: string): number => split(readings[key]?.[day]).value ?? 0;
    const changes = days
      .filter((day) => counted(before, day) !== counted(after, day))
      .map((day) => `${day} ${counted(before, day)} → ${counted(after, day)}`);
    const label = `alive ${key.slice(ALIVE.length).replaceAll('_', ' ')}`;
    return changes.length === 0 ? [] : [`  ${label.padEnd(14)} ${changes.join('   ')}`];
  });
}

export function renderDiff(before: Snapshot, after: Snapshot): string {
  const baseline = new Map(Object.entries(before).map(([label, readings]) => [setupName(label), readings]));
  const groups = Object.entries(after).flatMap(([label, readings]) => {
    const old = baseline.get(setupName(label));
    if (old === undefined) return [`${label}\n  not in the baseline`];
    const lines = READINGS.flatMap((reading) => {
      const was = old[reading.id] ?? {};
      const changes = Object.entries(readings[reading.id] ?? {}).flatMap(([day, sample]) => {
        if (!Object.hasOwn(was, day)) return [];
        const from = split(was[day]);
        const to = split(sample);
        if (from.grade === to.grade && !moved(from.value, to.value, reading.digits)) return [];
        return [`${day} ${show(from, reading.digits)} → ${show(to, reading.digits)}`];
      });
      return changes.length === 0 ? [] : [`  ${reading.label.padEnd(14)} ${changes.join('   ')}`];
    });
    lines.push(...aliveLines(old, readings));
    const baselineDays = sampleDays(old);
    const runDays = sampleDays(readings);
    const unseen = [...runDays].filter((day) => !baselineDays.has(day));
    const unrun = [...baselineDays].filter((day) => !runDays.has(day));
    if (unseen.length > 0) lines.push(`  ${unseen.join(' ')}: not in the baseline`);
    if (unrun.length > 0) lines.push(`  ${unrun.join(' ')}: not in this run`);
    return lines.length === 0 ? [] : [[label, ...lines].join('\n')];
  });
  return groups.length === 0 ? 'no change' : groups.join('\n\n');
}
