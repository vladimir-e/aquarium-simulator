import { hourName } from '../tank/figures.js';
import type { Forecast } from './forecast.js';
import { GAUGES, kin, pastEdge, say, sayWithUnit, type Edges, type GaugeId, type Reads, type Side } from './gauges.js';

/** What an act does to the tank that a keeper has to know, before anything else about it. */
export interface Verdict {
  harm: boolean;
  text: string;
}

const WATCHED: readonly GaugeId[] = ['freeAmmonia', 'nitrite', 'oxygen', 'temperature', 'co2', 'nitrate', 'ph', 'level', 'film', 'greenWater'];

const past = (id: GaugeId, hours: readonly (number | null)[], edges: Edges): (Side | null)[] => hours.map((value) => pastEdge(id, value, edges));

function edgeSays(id: GaugeId, side: Side, edges: Edges): string {
  const { at, who } = edges[id]![side]!;
  const where = side === 'low' ? 'under' : 'over';
  return who ? `${where} the ${sayWithUnit(id, at)} the ${kin(who)} ${side === 'low' ? 'need' : 'can take'}` : `${where} the safe ${sayWithUnit(id, at)}`;
}

const verb = (side: Side): string => (side === 'low' ? 'drops' : 'rises');

function harmOf(id: GaugeId, hours: readonly (number | null)[], edges: Edges): string {
  const out = past(id, hours, edges);
  const from = out.findIndex((side) => side !== null);
  const side = out[from]!;
  const worst = hours.reduce<number>((a, b, i) => (out[i] === side && b !== null ? (side === 'low' ? Math.min(a, b) : Math.max(a, b)) : a), side === 'low' ? Infinity : -Infinity);
  const last = out.length - 1 - [...out].reverse().findIndex((each) => each !== null);
  const lasts = hours.length === 1 ? '' : last === hours.length - 1 ? ' In two days it is there still.' : ` It is back in ${counted(last + 1 - from)}.`;
  return `${GAUGES[id].name} ${verb(side)} to ${sayWithUnit(id, worst)}, ${edgeSays(id, side, edges)}.${lasts}`;
}

const counted = (hours: number): string => (hours === 1 ? 'an hour' : `${hours} hours`);

/**
 * The first line an act takes the tank over, or else the first it keeps it from:
 * the act's own two days held against the same two with nothing done. Before
 * they are run it judges the hour it is done in.
 */
export function verdict(
  { now, after, edges }: { now: Reads; after: Reads; edges: Edges },
  run: { left: Forecast; done: Forecast } | null
): Verdict | null {
  const hours = (id: GaugeId): { left: (number | null)[]; done: (number | null)[] } =>
    run ? { left: run.left[id], done: run.done[id] } : { left: [now[id]], done: [after[id]] };
  const isOut = (id: GaugeId, values: (number | null)[]): boolean => past(id, values, edges).some((side) => side !== null);

  const crossed = WATCHED.find((id) => isOut(id, hours(id).done) && !isOut(id, hours(id).left));
  if (crossed) return { harm: true, text: harmOf(crossed, hours(crossed).done, edges) };

  const spared = WATCHED.find((id) => isOut(id, hours(id).left) && !isOut(id, hours(id).done));
  if (!spared) return null;
  const { left } = hours(spared);
  const side = past(spared, left, edges).find((each) => each !== null)!;
  const out = past(spared, left, edges).filter((each) => each !== null).length;
  const held = `${GAUGES[spared].name} comes back inside ${sayWithUnit(spared, edges[spared]![side]!.at)}`;
  return { harm: false, text: run ? `${held}. Left alone it stands past it for ${counted(out)} of the next 48.` : `${held}.` };
}

const DAY = 24;

const hourSays = (fromHour: number, ahead: number): string => {
  const hour = fromHour + ahead;
  return `${hourName(hour % DAY)} ${['today', 'tomorrow', 'the day after'][Math.floor(hour / DAY)]!}`;
};

/** How a figure's two days compare, once both are run. They have met only once they stay together a whole day: many a figure crosses itself every morning. */
export function outcome(id: GaugeId, left: readonly (number | null)[], done: readonly (number | null)[], fromHour: number): string {
  const apart = left.map((value, hour) => Math.abs((value ?? 0) - (done[hour] ?? 0)));
  const least = 10 ** -GAUGES[id].digits;
  const last = apart.map((gap) => gap >= least).lastIndexOf(true);
  if (last === -1) return `${GAUGES[id].name} goes on as it would have.`;
  if (last < left.length - 1 - DAY) return `By ${hourSays(fromHour, last + 1)} it makes no difference.`;
  const says = (hour: number): string => `${sayWithUnit(id, done[hour] ?? null)}, not ${say(id, left[hour])}`;
  const widest = apart.indexOf(Math.max(...apart));
  const end = apart.length - 1;
  return apart[end]! >= apart[widest]! / 2 ? `In two days ${says(end)}.` : `Furthest apart at ${hourSays(fromHour, widest)}: ${says(widest)}.`;
}
