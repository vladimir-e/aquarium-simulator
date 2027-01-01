import { HEALTHY_CONDITION, isPowered } from '../../index.js';
import { severityOf, sideOut, type Edges, type Severity } from '../bands/bands.js';
import { deedsOf, type Deed } from '../hands/record.js';
import { BACTERIA, CONDITIONS, GAUGES, say, shown, type GaugeId } from '../bands/gauges.js';
import type { LabTank } from '../terms.js';
import type { Lens } from './lenses.js';
import { DAY } from '../figures.js';
import { RECORDED_DAYS } from '../run/sampling.js';
import { recordOf, standingOf } from './standing.js';

/** A figure over the days behind a tank: thirty of them, or the last few. */
export interface Course {
  gauge: GaugeId;
  value: string;
  severity: Severity | null;
  /** Its samples, oldest first, the last of them now. */
  points: { tick: number; value: number }[][];
  /** The figures its row runs between, foot to head. */
  domain: readonly [number, number];
  /** Where its band ends, where it does, for as long as the same lived here. */
  bands: Band[];
}

/** The figure a lens follows, as its row on the recorder has it. */
export interface Trace extends Course {
  label: string;
  unit: string;
}

interface Ends {
  low?: number;
  high?: number;
}

export interface Band extends Ends {
  from: number;
  until: number;
}

/** A condition is drawn from here up, a little under the line of good health. */
const POOR = HEALTHY_CONDITION - 10;
const isCondition = (id: GaugeId): boolean => CONDITIONS.some((each) => each === id);
/** The least of a band's width a row spans, so that a steady figure is drawn steady. */
const LEAST_OF_BAND = 0.25;
/** How far past what was recorded, by its own span, an edge is still drawn in. */
const IN_REACH = 1.5;

function domainOf(id: GaugeId, values: number[], { low, high }: Ends): readonly [number, number] {
  let [least, most] = [Math.min(...values), Math.max(...values)];
  if (isCondition(id)) return [Math.min(least, POOR), 104];
  if (low === undefined) return [0, Math.max(most * 1.08, (high ?? 0) * 1.12) || 1];
  const span = Math.max(most - least, high === undefined ? 0 : (high - low) * LEAST_OF_BAND) || 1;
  const middle = (least + most) / 2;
  [least, most] = [Math.min(least, middle - span / 2), Math.max(most, middle + span / 2)];
  if (low > least - span * IN_REACH) least = Math.min(least, low);
  most = Math.max(most, low);
  if (high !== undefined && high < most + span * IN_REACH) most = Math.max(most, high);
  const air = (most - least) * 0.08;
  return [Math.max(0, least - air), most + air];
}

function endsOf(id: GaugeId, edges: Edges): Ends {
  const { low, high } = edges[id] ?? {};
  return { ...(low && { low: shown(id, low.watch) }), ...(high && { high: shown(id, high.watch) }) };
}

/** A figure as its row draws it: one that reads as in its band, by however little it is past the end, stands on it. */
function drawn(id: GaugeId, value: number, { low, high }: Ends, edges: Edges): number {
  const past = low !== undefined && value < low ? low : high !== undefined && value > high ? high : null;
  return past === null || sideOut(id, value, edges) ? value : past;
}

type Recorded = Pick<LabTank, 'state' | 'history' | 'done'>;

/** The last thirty days of the first of a lens's figures the tank has, or had until it died; null where it has none of them. */
export function traceOf({ trace }: Pick<Lens, 'trace'>, tank: Recorded): Trace | null {
  for (const { gauge, label, unit = GAUGES[gauge].unit } of trace) {
    const course = courseFor(gauge, tank);
    if (course) return { ...course, label, unit };
  }
  return null;
}

/** The last days of a figure; null where the tank has none of it. */
export function courseFor(gauge: GaugeId, tank: Recorded, days: number = RECORDED_DAYS): Course | null {
  const { state, history } = tank;
  const { reads, edges, past, lost } = standingOf(tank);
  const now = reads[gauge];
  if (now === null) return null;
  const died = now === 0 ? lost.find(({ gauges }) => gauges.includes(gauge)) : undefined;
  const from = state.tick - days * DAY;
  const points: Course['points'] = [[]];
  const bands: Band[] = [];
  let ends: Ends = {};
  let by: Edges | null = null;
  const hold = (tick: number, held: Edges): void => {
    if (held !== by) [by, ends] = [held, endsOf(gauge, held)];
    const last = bands.at(-1);
    if (last) last.until = tick;
    if (!last || last.low !== ends.low || last.high !== ends.high) bands.push({ ...ends, from: tick, until: tick });
  };
  const read = recordOf(gauge, history);
  history.ticks.forEach((tick, i) => {
    if (tick < from || tick >= state.tick) return;
    hold(tick, past[i]!);
    const value = died && i > died.sample ? 0 : read(i);
    if (value !== null) points.at(-1)!.push({ tick, value: drawn(gauge, value, ends, past[i]!) });
    else if (points.at(-1)!.length > 0) points.push([]);
  });
  hold(state.tick, edges);
  points.at(-1)!.push({ tick: state.tick, value: drawn(gauge, now, ends, edges) });
  return { gauge, value: say(gauge, now), severity: severityOf(gauge, now, edges), points, domain: domainOf(gauge, points.flat().map(({ value }) => value), ends), bands };
}

/** Deeds done in one hour by one of the two, as one mark on the clock. */
export interface MarkedHour {
  tick: number;
  by: Deed['by'];
  titles: string[];
}

/** A chore done again sooner than this is the keeper's routine, and says nothing on a clock of thirty days. */
const RARE = 6.5 * DAY;

/** What was done to a tank that is worth a mark: all a hand did, and what the keeper does no oftener than weekly. */
function notable(tank: Pick<LabTank, 'history' | 'done'>): Deed[] {
  const deeds = deedsOf(tank);
  return deeds.filter(({ by, hand, tick }) => by === 'hand' || !deeds.some((other) => other.by === 'keeper' && other.hand === hand && other.tick !== tick && Math.abs(other.tick - tick) < RARE));
}

export function marksOf(tank: Pick<LabTank, 'state' | 'history' | 'done'>, days: number = RECORDED_DAYS): MarkedHour[] {
  const marks: MarkedHour[] = [];
  for (const { tick, by, title } of notable(tank)) {
    if (tick < tank.state.tick - days * DAY) continue;
    const same = marks.find((mark) => mark.tick === tick && mark.by === by);
    if (!same) marks.push({ tick, by, titles: [title] });
    else if (!same.titles.includes(title)) same.titles.push(title);
  }
  return marks;
}

/** A stretch of hours the filter stood still in, until it ran again or to now. */
export interface Stop {
  from: number;
  until: number;
}

/** The figures a filter keeps where they belong for as long as it runs. */
export const FILTERED: readonly GaugeId[] = ['freeAmmonia', 'ammonia', 'nitrite', 'oxygen', 'filterFlow', 'flow', ...BACTERIA];

/** All of them, where it ever ran. */
export function filterStops({ state, history: { ticks, readings } }: Pick<LabTank, 'state' | 'history'>, days: number = RECORDED_DAYS): Stop[] {
  const flows = [...ticks.map((tick, i) => ({ tick, runs: readings.filter_flow[i]! > 0 })), { tick: state.tick, runs: isPowered(state.equipment.filter) }].filter(({ tick }) => tick >= state.tick - days * DAY);
  const stops: Stop[] = [];
  flows.forEach(({ tick, runs }, i) => {
    const last = stops.at(-1);
    if (last && flows[i - 1] && !flows[i - 1]!.runs) last.until = tick;
    else if (!runs) stops.push({ from: tick, until: tick });
  });
  return flows.some(({ runs }) => runs) ? stops : [];
}
