import { getLightOutput } from '../../index.js';
import { severityOf, sideOut, type Edge, type Edges, type Severity, type Side } from '../bands/bands.js';
import type { GaugeId, Reads } from '../bands/gauges.js';
import type { Species } from '../draw/catalogue.js';
import { DAY } from '../figures.js';
import { stoppedIn } from '../hands/record.js';
import { once } from '../once.js';
import type { DeviceId, LabTank } from '../terms.js';
import { courseOf, hungerOf, reserveOf } from './condition.js';
import { recordOf, standingOf, type Loss } from './standing.js';

/** Every figure a tank is judged by, gravest first: of two as far out, the first is the finding. */
export const JUDGED = [
  'bodies',
  'freeAmmonia',
  'nitrite',
  'oxygen',
  'temperature',
  'co2',
  'ammonia',
  'ph',
  'nitrate',
  'level',
  'weakestFish',
  'crawlerCondition',
  'weakestPlant',
  'fishFed',
  'kh',
  'gh',
  'phosphate',
  'waste',
  'mulm',
  'greenWater',
  'film',
] as const satisfies readonly GaugeId[];

export type Judged = (typeof JUDGED)[number];

/** The figures with a band that are judged as another: a condition by the weakest it is of. */
export const JUDGED_AS = {
  fishCondition: 'weakestFish',
  bladderSnailCondition: 'crawlerCondition',
  neriteCondition: 'crawlerCondition',
  cherryShrimpCondition: 'crawlerCondition',
  amanoShrimpCondition: 'crawlerCondition',
  plantCondition: 'weakestPlant',
} as const satisfies Partial<Record<GaugeId, Judged>>;

export const isJudged = (gauge: GaugeId): gauge is Judged => (JUDGED as readonly GaugeId[]).includes(gauge);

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

export function outOf(gauge: Judged, value: number | null | undefined, edges: Edges): Out | null {
  const side = sideOut(gauge, value, edges);
  const severity = severityOf(gauge, value, edges);
  if (value === null || value === undefined || side === null || severity === null || severity === 'safe') return null;
  const edge = edges[gauge]![side]!;
  return { gauge, side, severity, value, edge, far: farOut(value, edge) };
}

/** Furthest out first. An alert comes before any watch, and of two as far out the graver. */
const byGravity = (a: Pick<Out, 'gauge' | 'severity' | 'far'>, b: Pick<Out, 'gauge' | 'severity' | 'far'>): number =>
  Number(b.severity === 'alert') - Number(a.severity === 'alert') || b.far - a.far || JUDGED.indexOf(a.gauge) - JUDGED.indexOf(b.gauge);

/** Every figure out of its band, the most wrong first. */
export const outsOf = (reads: Reads, edges: Edges): Out[] => JUDGED.flatMap((gauge) => outOf(gauge, reads[gauge], edges) ?? []).sort(byGravity);

/** Something wrong with a tank: a figure out of its band, somebody who died out, some whose condition falls by the day inside its band, or some who go hungrier than the fish together do. `stopped` are the devices whose standing still may be behind it. */
export type Wrong = Out & { lost?: Loss; falling?: Species[]; hungry?: Species[]; stopped?: DeviceId[] };

function fallingIn(tank: LabTank): Wrong[] {
  const { fish, colonies, plants } = tank.state;
  const { reads, edges } = standingOf(tank);
  return ([['weakestFish', fish], ['crawlerCondition', colonies], ['weakestPlant', plants]] as const).flatMap(([gauge, held]): Wrong[] => {
    const falling = [...new Set(held.map(({ species }): Species => species))].filter((species) => courseOf(tank, species) === 'falling');
    const edge = edges[gauge]?.low;
    if (falling.length === 0 || !edge || outOf(gauge, reads[gauge], edges)) return [];
    return [{ gauge, side: 'low', severity: 'watch', value: reads[gauge]!, edge, far: 0, falling }];
  });
}

function hungryIn(tank: LabTank): Wrong[] {
  const { reads, edges } = standingOf(tank);
  const edge = edges.fishFed?.low;
  const all = outOf('fishFed', reads.fishFed, edges);
  if (!edge || all?.severity === 'alert') return [];
  const { fish, colonies } = tank.state;
  const hungry = [...new Set([...fish, ...colonies].map(({ species }): Species => species))]
    .filter((species) => hungerOf(tank, species) !== 'safe')
    .sort((a, b) => reserveOf(tank, a)! - reserveOf(tank, b)!);
  const out = hungry[0] && outOf('fishFed', reserveOf(tank, hungry[0]), edges);
  return out && out.severity !== all?.severity ? [{ ...out, hungry: hungry.filter((species) => hungerOf(tank, species) === out.severity) }] : [];
}

/**
 * Everything wrong with a tank, the most wrong first. Where nobody is left the
 * dead come before all else; where somebody is, after whatever still harms them.
 */
export const wrongsOf = once((tank: LabTank): Wrong[] => {
  const { reads, edges, lost, isEmpty } = standingOf(tank);
  const outs = outsOf(reads, edges).map((out): Wrong => {
    const loss = lost.find(({ gauges }) => gauges[0] === out.gauge);
    return loss ? { ...out, lost: loss, far: isEmpty ? Infinity : 1 } : out;
  });
  const stopped = stoppedIn(tank);
  return [...outs, ...fallingIn(tank), ...hungryIn(tank)].map((wrong) => (stopped.length > 0 ? { ...wrong, stopped } : wrong)).sort(byGravity);
});

/** A figure out of its band at a sample, by the bands of who lived there then. */
export interface Swing extends Out {
  tick: number;
}

function outAt(tank: LabTank, sample: number, gauge: Judged, read: ReturnType<typeof recordOf>): Swing | null {
  const out = outOf(gauge, read(sample), standingOf(tank).past[sample]!);
  return out && { ...out, tick: tank.history.ticks[sample]! };
}

/** The furthest each figure was out of its band from one tick to another, the furthest out first. */
export function swingsIn(tank: LabTank, from: number, until: number): Swing[] {
  const { history } = tank;
  const within = history.ticks.flatMap((tick, sample) => (tick > from && tick <= until ? [sample] : []));
  return JUDGED.flatMap((gauge) => {
    const read = recordOf(gauge, history);
    const [worst] = within.flatMap((sample) => outAt(tank, sample, gauge, read) ?? []).sort(byGravity);
    return worst ? [worst] : [];
  }).sort(byGravity);
}

/** The deaths of animals on record that came with a figure as far out as this, and the tick of the last. */
export function deathsWith({ state, history }: LabTank, { gauge, side, edge }: Pick<Out, 'gauge' | 'side' | 'edge'>): { count: number; last: number } | null {
  const read = recordOf(gauge, history);
  const deaths = state.logs.filter(({ event, tick }) => {
    const sample = history.ticks.filter((each) => each <= tick).length - 1;
    return (event === 'fish-died' || event === 'colony-died') && sample >= 0 && outOf(gauge, read(sample), { [gauge]: { [side]: edge } }) !== null;
  });
  return deaths.length > 0 ? { count: deaths.reduce((sum, { count = 1 }) => sum + count, 0), last: Math.max(...deaths.map(({ tick }) => tick)) } : null;
}

/** What was out of its band in the day behind a tank, and would be for who lives here now. */
export const swingsOf = once((tank: LabTank): Swing[] => {
  const { tick } = tank.state;
  const { edges } = standingOf(tank);
  return swingsIn(tank, tick - DAY, tick).filter(({ gauge, side, value }) => outOf(gauge, value, edges)?.side === side);
});

/** Days running a figure has to leave its band and come back to be said to do it daily. */
const A_HABIT = 3;

export type PartOfDay = 'morning' | 'afternoon' | 'evening' | 'night';

/** Hours a night may run to, where the lamp is off. */
const isByNight = (hour: number): boolean => hour >= 18 || hour < 10;
const partOf = (hour: number): PartOfDay => (hour >= 5 && hour < 12 ? 'morning' : hour >= 12 && hour < 18 ? 'afternoon' : hour >= 18 && hour < 22 ? 'evening' : 'night');

/** The part of the day a figure leaves its band in, where it has left it and come back each of these last days: the one that holds every hour it was out, and the day where none does. */
export function habitOf(tank: LabTank, { gauge, side }: Swing): PartOfDay | 'day' | null {
  const { state, history } = tank;
  const read = recordOf(gauge, history);
  const outsOn = (back: number): { hours: number[]; all: number } => {
    const samples = history.ticks.flatMap((tick, sample) => (tick > state.tick - DAY * (back + 1) && tick <= state.tick - DAY * back ? [sample] : []));
    return { hours: samples.filter((sample) => outAt(tank, sample, gauge, read)?.side === side).map((sample) => history.ticks[sample]! % DAY), all: samples.length };
  };
  const days = Array.from({ length: A_HABIT }, (_, back) => outsOn(back));
  if (!days.every(({ hours, all }) => hours.length > 0 && hours.length < all)) return null;
  const { light } = state.equipment;
  const hours = days.flatMap((each) => each.hours);
  if (light.enabled && hours.every((hour) => isByNight(hour) && getLightOutput(light, hour) === 0)) return 'night';
  const [part, ...others] = new Set(hours.map(partOf));
  return others.length === 0 ? part! : 'day';
}
