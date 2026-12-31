import { DAY, capital, hourName } from '../figures.js';
import { HOURS_AHEAD, type Forecast, type Hours } from './forecast.js';
import { limitOf, pastEdge, theKin, type Edge, type Edges, type Side } from '../bands/bands.js';
import { GAUGES, inSentence, say, sayEdgeWithUnit, sayWithUnit, type GaugeId, type Reads } from '../bands/gauges.js';

export interface Verdict {
  harm: boolean;
  text: string;
}

/** A tank as a verdict looks at it: its figures now, and where they stop being safe for what lives in it. */
export interface Stand {
  reads: Reads;
  edges: Edges;
}

/** What a verdict watches, gravest first, and the least change in each worth a word. */
const WATCHED = {
  freeAmmonia: 0.003,
  nitrite: 0.1,
  oxygen: 0.5,
  temperature: 1,
  co2: 3,
  nitrate: 5,
  ph: 0.2,
  level: 2,
  film: 5,
  greenWater: 5,
} satisfies Partial<Record<GaugeId, number>>;

type Watched = keyof typeof WATCHED;

/** One side of one figure over the hours looked at. */
interface Look {
  edge: Edge | undefined;
  worst: number;
  /** Its mean over the last day of them: a figure that swings by the hour is no worse for swinging at another. */
  later: number;
  out: boolean[];
  hoursOut: number;
}

function lookAt(id: Watched, side: Side, hours: Hours, edges: Edges): Look | null {
  const held = hours.filter((value) => value !== null);
  if (held.length === 0) return null;
  const out = hours.map((value) => pastEdge(id, value, edges) === side);
  const last = held.slice(-DAY);
  return {
    edge: edges[id]?.[side],
    worst: side === 'low' ? Math.min(...held) : Math.max(...held),
    later: last.reduce((sum, value) => sum + value, 0) / last.length,
    out,
    hoursOut: out.filter(Boolean).length,
  };
}

const counted = (hours: number): string => (hours === 1 ? 'an hour' : `${hours} hours`);
const moves = (side: Side): string => (side === 'low' ? 'drops' : 'rises');

const where = (id: Watched, side: Side, edge: Edge): string => {
  const [past, at] = [side === 'low' ? 'under' : 'over', sayEdgeWithUnit(id, limitOf(edge))];
  return edge.who ? `${past} the ${at} ${theKin(edge.who)} ${side === 'low' ? 'need' : 'can take'}` : `${past} ${at}`;
};

/** How a figure that has crossed the line is told of it, from the figure on. */
const crossed = (id: Watched, side: Side, edge: Edge): string => (edge.who ? `, ${where(id, side, edge)}.` : `. ${capital(where(id, side, edge))} is dangerous.`);

function inside(id: Watched, side: Side, edge: Edge): string {
  const { who } = edge;
  const at = limitOf(edge);
  if (who) return `${capital(theKin(who))} ${side === 'low' ? 'need' : 'can take'} ${sayEdgeWithUnit(id, at)}.`;
  return `${side === 'low' ? 'Under' : 'Over'} ${sayEdgeWithUnit(id, at)} is dangerous.`;
}

function crossing(id: Watched, side: Side, { edge, worst, out }: Look, stoodThere: boolean): string {
  const to = `${GAUGES[id].name} ${stoodThere ? 'stands at' : `${moves(side)} to`} ${sayWithUnit(id, worst)}${crossed(id, side, edge!)}`;
  if (out.length === 1) return to;
  const last = out.lastIndexOf(true);
  return `${to} ${last === out.length - 1 ? 'Two days on, it is still there.' : `It is back in ${counted(last + 1 - out.indexOf(true))}.`}`;
}

/** How much worse a figure is for an act, where it is by enough to say. */
function worsening(id: Watched, side: Side, was: Look, is: Look): string | null {
  const isClear = (by: 'worst' | 'later'): boolean => (side === 'low' ? was[by] - is[by] : is[by] - was[by]) >= WATCHED[id];
  if (isClear('worst')) return `${GAUGES[id].name} ${moves(side)} to ${sayWithUnit(id, is.worst)}, not ${say(id, was.worst)}`;
  if (isClear('later')) return `${GAUGES[id].name} averages ${sayWithUnit(id, is.later)} over the second day, not ${say(id, was.later)}`;
  return null;
}

type Finding = { is: 'harm' | 'worsening' | 'relief'; text: string; otherwise?: string } | null;

function find(id: Watched, side: Side, left: { hours: Hours; edges: Edges }, done: { hours: Hours; edges: Edges }): Finding {
  const [was, is] = [lookAt(id, side, left.hours, left.edges), lookAt(id, side, done.hours, done.edges)];
  if (!was || !is) return null;
  const { name } = GAUGES[id];
  const worse = worsening(id, side, was, is);

  if (is.hoursOut > 0) {
    if (was.hoursOut === 0) return { is: 'harm', text: crossing(id, side, is, pastEdge(id, was.worst, done.edges) === side) };
    if (worse) return { is: 'harm', text: `${worse}${crossed(id, side, is.edge!)}` };
    if (is.hoursOut - was.hoursOut >= DAY / 2) return { is: 'harm', text: `${name} is ${where(id, side, is.edge!)} for ${counted(is.hoursOut)}, not ${was.hoursOut}.` };
    return null;
  }

  if (was.hoursOut > 0) {
    if (pastEdge(id, is.worst, left.edges) === side) return { is: 'relief', text: `${name} stands at ${sayWithUnit(id, is.worst)}, ${where(id, side, was.edge!)}. Nothing left here minds it.` };
    const held = `${name} comes back ${side === 'low' ? 'over' : 'under'} ${sayEdgeWithUnit(id, limitOf(was.edge!))}.`;
    const otherwise = `Left alone it is past that for ${Math.min(was.hoursOut, HOURS_AHEAD)} of the next ${HOURS_AHEAD} hours.`;
    return { is: 'relief', text: held, ...(was.out.length > 1 && { otherwise }) };
  }

  const hasRange = done.edges[id]?.low && done.edges[id].high;
  const isTowardHarm = is.edge && (!hasRange || (side === 'low' ? is.worst < is.edge.watch : is.worst > is.edge.watch));
  return worse && isTowardHarm ? { is: 'worsening', text: `${worse}. ${inside(id, side, is.edge!)}` } : null;
}

/**
 * The gravest thing an act does, or else what it puts right: its own two days
 * held against the same two with nothing done, each judged by what lives in its
 * tank. A relief never comes ahead of a figure the act makes worse. Before the
 * days are run it judges the hour the act is done in.
 */
export function verdict(now: Stand, after: Stand, run: { left: Forecast; done: Forecast } | null): Verdict | null {
  const findings = (Object.keys(WATCHED) as Watched[]).flatMap((id) =>
    (['low', 'high'] as const).map((side) =>
      find(id, side, { hours: run?.left[id] ?? [now.reads[id]], edges: now.edges }, { hours: run?.done[id] ?? [after.reads[id]], edges: after.edges })
    )
  );
  const first = (is: 'harm' | 'worsening' | 'relief'): Finding => findings.find((finding) => finding?.is === is) ?? null;
  const [harm, worse, relief] = [first('harm'), first('worsening'), first('relief')];
  if (harm) return { harm: true, text: harm.text };
  if (!relief) return null;
  return { harm: false, text: worse ? `${worse.text} ${relief.text}` : [relief.text, relief.otherwise].filter(Boolean).join(' ') };
}

export const hourSays = (fromHour: number, ahead: number): string => {
  const hour = fromHour + ahead;
  return `${hourName(hour % DAY)} ${['today', 'tomorrow', 'the day after'][Math.floor(hour / DAY)]!}`;
};

/** Hours after which an act makes no more difference to a figure; null for one still apart at the end of its two days. They have met only once they stay together a whole day: many a figure crosses itself every morning. */
export function meetsAfter(id: GaugeId, left: Hours, done: Hours): number | null {
  const last = left.map((value, hour) => Math.abs((value ?? 0) - (done[hour] ?? 0)) >= 10 ** -GAUGES[id].digits).lastIndexOf(true);
  return last < left.length - 1 - DAY ? last + 1 : null;
}

/** How a figure's two days compare, once both are run. */
export function outcome(id: GaugeId, left: Hours, done: Hours, fromHour: number): string {
  const met = meetsAfter(id, left, done);
  if (met === 0) return `It makes no difference to ${inSentence(id)}.`;
  if (met !== null) return `By ${hourSays(fromHour, met)} it makes no difference.`;
  const apart = left.map((value, hour) => Math.abs((value ?? 0) - (done[hour] ?? 0)));
  const widest = apart.indexOf(Math.max(...apart));
  const end = apart.length - 1;
  const says = (hour: number, when: string): string => `${sayWithUnit(id, done[hour] ?? null)} ${when}, ${say(id, left[hour])} if you leave it.`;
  return apart[end]! >= apart[widest]! / 2 ? says(end, 'in two days') : says(widest, `at ${hourSays(fromHour, widest)}`);
}
