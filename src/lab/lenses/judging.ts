import { getLightOutput, type SimulationState } from '../../index.js';
import { severityOf, sideOut, type Edge, type Edges, type Severity, type Side } from '../bands/bands.js';
import type { GaugeId, Reads } from '../bands/gauges.js';
import type { Species } from '../draw/catalogue.js';
import type { LastHour } from '../tank/hour.js';
import type { LabTank } from '../terms.js';
import { recordOf, standingOf, type Loss, type Standing } from './standing.js';

/** Every figure with a band, gravest first: of two as far out, the first is the finding. The fish and the plants are judged by their weakest, and no mean of them is. */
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

const DAY = 24;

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

/** Something wrong with a tank: a figure out of its band, somebody who died out, or some whose condition falls inside its band. */
export type Wrong = Out & { lost?: Loss; falling?: Species[] };

function fallingIn({ reads, edges, isEmpty }: Standing, hour: LastHour | null, { fish, plants, colonies }: SimulationState): Wrong[] {
  if (isEmpty || !hour) return [];
  const crews = colonies.map(({ species }) => species);
  const fishes = fish.map(({ species }) => species);
  const planted = plants.map(({ species }) => species);
  return ([['weakestFish', fishes], ['crawlerCondition', crews], ['weakestPlant', planted]] as [Judged, Species[]][]).flatMap(([gauge, held]) => {
    const falling = hour.falling.filter((species) => held.includes(species));
    const edge = edges[gauge]?.low;
    if (falling.length === 0 || !edge || outOf(gauge, reads[gauge], edges)) return [];
    return [{ gauge, side: 'low', severity: 'watch', value: reads[gauge]!, edge, far: 0, falling }];
  });
}

const found = new WeakMap<LabTank, Wrong[]>();

/**
 * Everything wrong with a tank, the most wrong first. Where nobody is left the
 * dead come before all else; where somebody is, after whatever still harms them.
 */
export function wrongsOf(tank: LabTank): Wrong[] {
  const kept = found.get(tank);
  if (kept) return kept;
  const standing = standingOf(tank);
  const { reads, edges, lost, isEmpty } = standing;
  const outs = outsOf(reads, edges).map((out): Wrong => {
    const loss = lost.find(({ gauges }) => gauges[0] === out.gauge);
    return loss ? { ...out, lost: loss, far: isEmpty ? Infinity : 1 } : out;
  });
  const wrongs = [...outs, ...fallingIn(standing, tank.hour, tank.state)].sort(byGravity);
  found.set(tank, wrongs);
  return wrongs;
}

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

const swings = new WeakMap<LabTank, Swing[]>();

/** What was out of its band in the day behind a tank, and would be for who lives here now. */
export function swingsOf(tank: LabTank): Swing[] {
  const kept = swings.get(tank);
  if (kept) return kept;
  const { tick } = tank.state;
  const { edges } = standingOf(tank);
  const all = swingsIn(tank, tick - DAY, tick).filter(({ gauge, side, value }) => outOf(gauge, value, edges)?.side === side);
  swings.set(tank, all);
  return all;
}

/** Days running a figure has to leave its band and come back to be said to do it daily. */
const A_HABIT = 3;

/** Whether a figure has left its band and come back each of these last days, and whether it is the dark that takes it there. */
export function habitOf(tank: LabTank, { gauge, side }: Swing): 'night' | 'day' | null {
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
  const dark = hours.filter((hour) => getLightOutput(light, hour) === 0);
  return light.enabled && dark.length * 2 > hours.length ? 'night' : 'day';
}
