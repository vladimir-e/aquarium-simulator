import type { SimulationState } from '../../index.js';
import { edgesOf, kin, severityOf, sideOut, type Edge, type Edges, type Severity, type Side } from '../hands/bands.js';
import { readAll, say, sayWithUnit, type GaugeId, type Reads } from '../hands/gauges.js';
import type { LastHour } from '../tank/hour.js';
import { sayAmountWithUnit } from './amounts.js';
import { sayCause } from './causes.js';
import { stockOf } from './lenses.js';

/** What each figure is said to be doing once it is out of its band on a side. */
type Says = { [S in Side]?: (value: string) => string };

/** Every figure with a band, gravest first: of two as far out, the first is the finding. */
const SENTENCES = {
  bodies: { high: (v) => `There are ${v} of bodies in the tank` },
  freeAmmonia: { high: (v) => `Free ammonia is standing at ${v}` },
  nitrite: { high: (v) => `Nitrite is standing at ${v}` },
  oxygen: { low: (v) => `Oxygen is down to ${v}`, high: (v) => `Oxygen is up at ${v}` },
  temperature: { low: (v) => `The water has cooled to ${v}`, high: (v) => `The water has warmed to ${v}` },
  co2: { low: (v) => `CO₂ is drawn down to ${v}`, high: (v) => `CO₂ is up at ${v}` },
  ammonia: { high: (v) => `Ammonia is standing at ${v}` },
  ph: { low: (v) => `pH has fallen to ${v}`, high: (v) => `pH has climbed to ${v}` },
  nitrate: { high: (v) => `Nitrate has gathered to ${v}` },
  level: { low: (v) => `The water is down to ${v} of the tank` },
  fishCondition: { low: (v) => `The fish are down to ${v} of their condition` },
  crawlerCondition: { low: (v) => `Snails and shrimp are down to ${v} of their condition` },
  plantCondition: { low: (v) => `The plants are down to ${v} of their condition` },
  fishFed: { low: (v) => `The fish are down to ${v} of their reserve` },
  kh: { low: (v) => `The carbonate is down to ${v}`, high: (v) => `The carbonate is up at ${v}` },
  gh: { low: (v) => `Hardness is down to ${v}`, high: (v) => `Hardness is up at ${v}` },
  phosphate: { high: (v) => `Phosphate has gathered to ${v}` },
  waste: { high: (v) => `There are ${v} of waste loose in the water` },
  mulm: { high: (v) => `There are ${v} of mulm in the bed` },
  greenWater: { high: (v) => `Green water has reached ${v}` },
  film: { high: (v) => `Film covers ${v} of the glass` },
} as const satisfies Partial<Record<GaugeId, Says>>;

export type Judged = keyof typeof SENTENCES;
export const JUDGED = Object.keys(SENTENCES) as Judged[];

export interface Out {
  gauge: Judged;
  side: Side;
  severity: Exclude<Severity, 'safe'>;
  value: number;
  edge: Edge;
  /** 0 at the edge of its band, 1 at its alert line, and on past it by the same measure. */
  far: number;
}

/** How far out of its band a figure stands, by the width of the watch it keeps; by its own size where it alerts at once. */
function farOut(value: number, { watch, alert }: Edge): number {
  const span = Math.abs(alert - watch);
  return span > 0 ? Math.abs(value - watch) / span : 1 + Math.abs(value - alert) / Math.abs(alert);
}

function outOf(gauge: Judged, reads: Reads, edges: Edges): Out | null {
  const value = reads[gauge];
  const side = sideOut(gauge, value, edges);
  const severity = severityOf(gauge, value, edges);
  if (value === null || side === null || severity === null || severity === 'safe') return null;
  const edge = edges[gauge]![side]!;
  return { gauge, side, severity, value, edge, far: farOut(value, edge) };
}

/** The figure furthest out of its band. An alert comes before any watch, and of two as far out the graver. */
export function mostWrong(reads: Reads, edges: Edges): Out | null {
  const out = JUDGED.flatMap((gauge) => outOf(gauge, reads, edges) ?? []);
  const first = (severity: Severity): Out | null => out.filter((one) => one.severity === severity).reduce<Out | null>((a, b) => (a && a.far >= b.far ? a : b), null);
  return first('alert') ?? first('watch');
}

export interface Finding {
  severity: Severity;
  chip: string;
  sentence: string;
  /** Its band, then what feeds it and what drains it, a sentence each. */
  lines: string[];
}

const capital = (text: string): string => text[0]!.toUpperCase() + text.slice(1);

function bandOf({ gauge, side, edge: { watch, alert, who } }: Out): string {
  const [low, at] = [side === 'low', sayWithUnit(gauge, watch)];
  if (who) return `${capital(kin(who))} ${low ? 'need at least' : 'can take up to'} ${at}.`;
  if (watch === alert) return `It alerts ${low ? 'under' : 'past'} ${at}.`;
  return `Its band ${low ? 'starts' : 'ends'} at ${at}. It alerts ${low ? 'under' : 'past'} ${say(gauge, alert)}.`;
}

/** The largest feed and the largest drain of its last hour. The side that pushes it out comes first. pH has no stock of its own, and moves the other way from CO₂. */
function balanceOf({ gauge, side }: Out, hour: LastHour | null): string[] {
  const stock = gauge === 'ph' ? 'co2' : stockOf(gauge);
  if (!stock || !hour) return [];
  const { feeds: [feed], drains: [drain] } = hour.ledgers[stock];
  const of = gauge === 'ph' ? ' of CO₂, which it moves against,' : '';
  const fed = feed ? `Largest feed${of} in the last hour: ${sayCause(feed)}, ${sayAmountWithUnit(stock, feed.amount)}.` : 'Nothing fed it in the last hour.';
  const drained = drain ? `Largest drain${of} in the last hour: ${sayCause(drain)}, ${sayAmountWithUnit(stock, drain.amount)}.` : 'Nothing drained it in the last hour.';
  const isFedOut = (side === 'high') !== (gauge === 'ph');
  return isFedOut ? [fed, drained] : [drained, fed];
}

const counted = (n: number, one: string, many: string): string[] => (n === 0 ? [] : [`${n} ${n === 1 ? one : many}`]);

function calm({ fish, plants, colonies }: SimulationState): Finding {
  const living = [...counted(fish.length, 'fish', 'fish'), ...counted(plants.length, 'plant', 'plants'), ...(colonies.length > 0 ? ['a crew of snails and shrimp'] : [])];
  if (living.length === 0) {
    return { severity: 'safe', chip: 'Nothing to judge', sentence: 'Nobody lives here yet', lines: ['Add fish or plants, and every reading is held to what they need.'] };
  }
  const listed = living.length > 1 ? `${living.slice(0, -1).join(', ')} and ${living.at(-1)}` : living[0]!;
  return { severity: 'safe', chip: 'In band', sentence: 'Nothing is out of its band', lines: [`${capital(listed)}, with every reading where they need it.`] };
}

export function findingOf(state: SimulationState, hour: LastHour | null): Finding {
  const out = mostWrong(readAll(state), edgesOf(state));
  if (!out) return calm(state);
  const { gauge, side, severity, value, edge } = out;
  const says = (SENTENCES[gauge] as Says)[side]!;
  return {
    severity,
    chip: `${severity === 'alert' ? 'Alert' : 'Watch'}, ${side === 'low' ? 'under' : 'over'} ${say(gauge, edge[severity])}`,
    sentence: says(sayWithUnit(gauge, value)),
    lines: [bandOf(out), ...balanceOf(out, hour)],
  };
}

/** Whether a gauge has a sentence, and so can be a finding, on a side. */
export const isTold = (gauge: GaugeId, side: Side): boolean => gauge in SENTENCES && side in SENTENCES[gauge as Judged];
