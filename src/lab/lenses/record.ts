import { COLONY_SPECIES } from '../../index.js';
import type { History } from '../../keeper/index.js';
import { edgesOf, severityOf, type Edges, type Severity } from '../hands/bands.js';
import { deedsOf, type Deed } from '../hands/record.js';
import { GAUGES, say, type Gauge, type GaugeId } from '../hands/gauges.js';
import type { LabTank } from '../terms.js';
import type { Lens } from './lenses.js';

type Column = (number | null)[];

/** What a tank's history holds of a gauge, in the gauge's unit. */
export function recordOf(id: GaugeId, { readings, ticks }: History): Column {
  if (id === 'crawlerCondition') {
    return ticks.map((_, i) => {
      const held = COLONY_SPECIES.map((species) => readings[`${species}_condition`][i] ?? null).filter((value) => value !== null);
      return held.length > 0 ? Math.min(...held) : null;
    });
  }
  const { of, convert = (v): number => v }: Gauge = GAUGES[id];
  return of ? readings[of].map((value) => (value === null ? null : convert(value))) : [];
}

export const RECORDED_DAYS = 30;
const HOURS = RECORDED_DAYS * 24;

export interface Trace {
  gauge: GaugeId;
  label: string;
  unit: string;
  value: string;
  severity: Severity | null;
  /** Its samples, oldest first, the last of them now. */
  points: { tick: number; value: number }[][];
  /** The figures its row runs between, foot to head. */
  domain: readonly [number, number];
  /** Where its band ends, where it does. */
  band: { low?: number; high?: number };
}

/** A condition is drawn from here up: nothing alive stands much lower for long. */
const POOR = 60;
/** The least of a band's width a row spans, so that a steady figure is drawn steady. */
const LEAST_OF_BAND = 0.25;
/** How far past what was recorded, by its own span, an edge is still drawn in. */
const IN_REACH = 1.5;

function domainOf(id: GaugeId, values: number[], { low, high }: Trace['band']): readonly [number, number] {
  const { unit }: Gauge = GAUGES[id];
  let [least, most] = [Math.min(...values), Math.max(...values)];
  if (unit === '%') return [Math.min(least, POOR), 104];
  if (low === undefined) return [0, Math.max(most * 1.08, (high ?? 0) * 1.12) || 1];
  const span = Math.max(most - least, high === undefined ? 0 : (high - low) * LEAST_OF_BAND) || 1;
  const middle = (least + most) / 2;
  [least, most] = [Math.min(least, middle - span / 2), Math.max(most, middle + span / 2)];
  if (low > least - span * IN_REACH) least = Math.min(least, low);
  if (high !== undefined && high < most + span * IN_REACH) most = Math.max(most, high);
  const air = (most - least) * 0.08;
  return [least - air, most + air];
}

export function bandIn(id: GaugeId, edges: Edges): Trace['band'] {
  const { low, high } = edges[id] ?? {};
  return { ...(low && { low: low.watch }), ...(high && { high: high.watch }) };
}

/** The last thirty days of the first of a lens's figures the tank has; null where it has none of them. */
export function traceOf(lens: Pick<Lens, 'trace'>, { state, history }: Pick<LabTank, 'state' | 'history'>): Trace | null {
  const found = lens.trace.find(({ gauge }) => GAUGES[gauge].read(state) !== null);
  if (!found) return null;
  const { gauge, label, unit = GAUGES[gauge].unit } = found;
  const edges = edgesOf(state);
  const now = GAUGES[gauge].read(state)!;
  const from = state.tick - HOURS;
  const points: Trace['points'] = [[]];
  recordOf(gauge, history).forEach((value, i) => {
    const tick = history.ticks[i]!;
    if (tick < from || tick >= state.tick) return;
    if (value !== null) points.at(-1)!.push({ tick, value });
    else if (points.at(-1)!.length > 0) points.push([]);
  });
  points.at(-1)!.push({ tick: state.tick, value: now });
  const band = bandIn(gauge, edges);
  return { gauge, label, unit, value: say(gauge, now), severity: severityOf(gauge, now, edges), points, domain: domainOf(gauge, points.flat().map(({ value }) => value), band), band };
}

/** Deeds done in one hour by one of the two, as one mark on the clock. */
export interface Mark {
  tick: number;
  by: Deed['by'];
  titles: string[];
}

export function marksOf(tank: Pick<LabTank, 'state' | 'history' | 'done'>): Mark[] {
  const marks: Mark[] = [];
  for (const { tick, by, title } of deedsOf(tank)) {
    if (tick < tank.state.tick - HOURS) continue;
    const same = marks.find((mark) => mark.tick === tick && mark.by === by);
    if (!same) marks.push({ tick, by, titles: [title] });
    else if (!same.titles.includes(title)) same.titles.push(title);
  }
  return marks;
}

/** The stretches the filter stood still in, where it ever ran. */
export function filterStops({ state, history: { ticks, readings } }: Pick<LabTank, 'state' | 'history'>): { from: number; until: number }[] {
  const flows = [...ticks.map((tick, i) => ({ tick, runs: readings.filter_flow[i]! > 0 })), { tick: state.tick, runs: state.equipment.filter.enabled }].filter(({ tick }) => tick >= state.tick - HOURS);
  const stops: { from: number; until: number }[] = [];
  flows.forEach(({ tick, runs }, i) => {
    if (runs) return;
    const last = stops.at(-1);
    if (last && flows[i - 1] && !flows[i - 1]!.runs) last.until = tick;
    else stops.push({ from: tick, until: tick });
  });
  return flows.some(({ runs }) => runs) ? stops : [];
}
