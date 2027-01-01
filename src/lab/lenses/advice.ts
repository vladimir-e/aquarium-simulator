import { isColonySpecies, type SimulationState } from '../../index.js';
import { edgesOf, isOut, pastEdge, sideOut, type Edges, type Severity } from '../bands/bands.js';
import { GAUGES, say, sayWithUnit, type GaugeId } from '../bands/gauges.js';
import { drawingOf, isAnimal, type Species } from '../draw/catalogue.js';
import { DAY, capital, mean } from '../figures.js';
import { candidatesFor, isStocking } from '../hands/candidates.js';
import type { Forecast, Hours, Lived } from '../hands/forecast.js';
import { DEVICE_IDS, isRunning } from '../hands/devices.js';
import { reached } from '../hands/index.js';
import { stoppedIn, titleOf } from '../hands/record.js';
import { once } from '../once.js';
import type { LabTank, Reach } from '../terms.js';
import { JUDGED, byGravity, outOf, type Judged, type Out } from './judging.js';
import { conditionGauge, speciesHeld } from './species.js';

/** Points of condition anyone may end two days lower by and be no worse off: one settles anew by about as much after any chore. */
const HARM = 5;
/** Points of condition an act has to be good for to be help: under them nobody would see it. */
const HEALS = 2;
/** % of a reserve, which a ration fills slowly. */
const FEEDS = 1;
/** The share of a band's width a figure has to be moved by for it to matter, for better or for worse. */
const CLEAR = 0.1;
/** Digits of a figure as it is shown that are no more than its flicker. */
const FLICKER = 1.5;
/** What a way of an act that brings nothing into danger has to do, of what the most of it would, to be taken in its place. */
const GENTLER = 1 / 3;

/** What an act may be for: a figure of the water, or the condition or the reserve of a species. */
export interface Target {
  gauge: GaugeId;
  species?: Species;
}

/** Something wrong with a tank, now or within two days of leaving it alone, as it stands at its worst. */
export type Concern = Out & Target;

interface Harm {
  points: number;
  says: string;
}

/** One act, and what the two days after it come to beside the same two left alone. */
export interface Row {
  reach: Reach;
  title: string;
  after: SimulationState;
  done: Forecast;
  /** What it does to those who live here, where it harms any. */
  harm: Harm | null;
  /** The figure it leaves worst off, where it leaves any worse. */
  cost: { says: string; severity: Severity } | null;
  /** Whether it starts a device again that was stopped here, or one the tank has not had running. */
  starts: 'again' | 'new' | null;
  isOffered: boolean;
}

export interface Table {
  state: SimulationState;
  left: Forecast;
  concerns: Concern[];
  rows: Row[];
}

const LIFE: readonly GaugeId[] = ['weakestFish', 'crawlerCondition', 'weakestPlant', 'fishFed'] satisfies Judged[];
const WATER = JUDGED.filter((gauge) => !LIFE.includes(gauge));

const secondDay = (hours: Hours): number => mean(hours.slice(-DAY).map((value) => value ?? 0));

const theOnes = (species: Species): string => `the ${drawingOf(species).many}`;

const isDead = ({ condition }: Lived): boolean => condition.at(-1) === null;

/** Everyone here both with an act and without it. Whom it takes out is not among them, and has not died of it. */
const bothIn = (left: Forecast, done: Forecast): string[] => Object.keys(left.lives).filter((id) => left.lives[id]!.condition[0] !== null && done.lives[id]?.condition[0] != null);

/** The worst off of a species by the hour, the dead at nothing. One that dies either way tells nothing of an act. */
function leastOf({ gauge, species }: Target, run: Forecast, beside: Forecast): Hours {
  const all = bothIn(run, beside).filter((id) => run.lives[id]!.species === species);
  const told = run === beside ? all : all.filter((id) => !isDead(run.lives[id]!) || !isDead(beside.lives[id]!));
  const standsAt = ({ condition, reserve }: Lived, hour: number): number => (gauge === 'fishFed' ? (reserve[hour] ?? reserve.filter((value) => value !== null).at(-1)!) : (condition[hour] ?? 0));
  return told.length === 0 ? [] : run[gauge].map((_, hour) => Math.min(...told.map((id) => standsAt(run.lives[id]!, hour))));
}

export const hoursOf = (target: Target, run: Forecast, beside: Forecast = run): Hours => (target.species ? leastOf(target, run, beside) : run[target.gauge]);

/** How wide the band of a figure is: from nothing where it has no foot, and a low edge's own height where it has no head. */
function widthOf(gauge: GaugeId, edges: Edges): number | null {
  const { low, high } = edges[gauge] ?? {};
  return high ? high.watch - (low?.watch ?? 0) : (low?.watch ?? null);
}

/** How far out of its band a figure is, either way, by the hour. */
const beyond = (gauge: GaugeId, hours: Hours, edges: Edges): number[] => {
  const { low, high } = edges[gauge] ?? {};
  return hours.map((value) => (value === null || !sideOut(gauge, value, edges) ? 0 : Math.max((low?.watch ?? -Infinity) - value, value - (high?.watch ?? Infinity))));
};

const matters = (gauge: GaugeId, by: number, scale: number): boolean => by >= CLEAR * scale && by >= FLICKER * 10 ** -GAUGES[gauge].digits;

/** More oxygen than the water would hold by itself harms nobody. */
const isHarmless = ({ gauge, side }: Out): boolean => gauge === 'oxygen' && side === 'high';

const gravest = (gauge: GaugeId, hours: Hours, edges: Edges): Out | null =>
  hours.flatMap((value) => outOf(gauge as Judged, value, edges) ?? []).filter((out) => !isHarmless(out)).sort(byGravity)[0] ?? null;

/** The dead before anything, for they foul the water of all the rest; then the gravest, and of two as grave whoever lives here before the water they live in: it matters for what it does to them. */
const byNeed = (a: Concern, b: Concern): number =>
  Number(b.gauge === 'bodies') - Number(a.gauge === 'bodies') || Number(b.severity === 'alert') - Number(a.severity === 'alert') || Number(b.species !== undefined) - Number(a.species !== undefined) || Number(b.value === 0) - Number(a.value === 0) || byGravity(a, b);

/** Everything wrong here or about to be, the most wrong first. A body to come is a death to come, and told as that. */
export const concernsOf = once((tank: LabTank, left: Forecast): Concern[] => {
  const { state } = tank;
  const edges = edgesOf(state);
  const inWater = WATER.flatMap((gauge) => {
    const [out, scale] = [gravest(gauge, gauge === 'bodies' ? left.bodies.slice(0, 1) : left[gauge], edges), widthOf(gauge, edges)];
    const isHere = sideOut(gauge, left[gauge][0], edges) !== null;
    return out && (isHere || matters(gauge, Math.max(...beyond(gauge, left[gauge], edges)), scale!)) ? [out] : [];
  });
  const inLife = speciesHeld(tank).flatMap(({ species, severity }): Concern[] => {
    const gauge = conditionGauge(state, species) as Judged;
    const hours = hoursOf({ gauge, species }, left);
    if (hours.length === 0) return [];
    const out = gravest(gauge, hours, edges);
    const hungry = isAnimal(species) ? gravest('fishFed', hoursOf({ gauge: 'fishFed', species }, left), edges) : null;
    const falls = hours[0]! - hours.at(-1)! > HARM || (isOut(severity) && !hungry);
    const falling: Out | null = falls ? { gauge, side: 'low', severity: 'watch', value: hours.at(-1)!, edge: edges[gauge]!.low!, far: 0 } : null;
    return [out ?? falling, hungry].flatMap((concern) => (concern ? [{ ...concern, species }] : []));
  });
  return [...inWater, ...inLife].sort(byNeed);
});

/** Grams of the dead an act takes out. What else leaves fewer of them is for whom it keeps alive. */
const bodiesOut = ({ state }: Table, { after }: Row): number => state.resources.carrion.grams - after.resources.carrion.grams;

/** How much an act does for what is wrong, or about to be, in its own units: 0 where that is too little to be help. */
export function helpFor(target: Target, table: Table, row: Row): number {
  if (target.gauge === 'bodies') return bodiesOut(table, row);
  const [{ state, left }, { done }] = [table, row];
  const edges = edgesOf(state);
  const [otherwise, then] = [hoursOf(target, left, done), hoursOf(target, done, left)];
  if (otherwise.length === 0) return 0;
  if (target.species) {
    const gained = Math.min(secondDay(then) - secondDay(otherwise), then.at(-1)! - otherwise.at(-1)!);
    return gained >= (target.gauge === 'fishFed' ? FEEDS : HEALS) ? gained : 0;
  }
  const { gauge } = target;
  const [far, near] = [secondDay(beyond(gauge, otherwise, edges)), secondDay(beyond(gauge, then, edges))];
  return matters(gauge, far - near, near === 0 ? 0 : (widthOf(gauge, edges) ?? Infinity)) ? far - near : 0;
}

/** Whether a figure out of its band is back in it for the whole of the second day with nothing done. */
export const comesBack = (target: Target, { state, left }: Table): boolean => hoursOf(target, left).slice(-DAY).every((value) => sideOut(target.gauge, value, edgesOf(state)) === null);

/** How far an act moves a figure nothing is wrong with over the second day after it, up or down: what has come back by then is nothing. */
export function moveOf(gauge: GaugeId, table: Table, row: Row): number {
  if (gauge === 'bodies') return -bodiesOut(table, row);
  const [{ state, left }, { done }] = [table, row];
  const [was, is] = [secondDay(left[gauge]), secondDay(done[gauge])];
  return matters(gauge, Math.abs(is - was), Math.min(widthOf(gauge, edgesOf(state)) ?? Infinity, Math.abs(was))) ? is - was : 0;
}

/** Who comes out of an act worst, where anyone does by more than a chore's worth or dies of it. */
function harmOf(left: Forecast, done: Forecast): Harm | null {
  const [worst] = bothIn(left, done)
    .map((id) => ({ was: left.lives[id]!, is: done.lives[id]! }))
    .filter(({ was }) => !isDead(was))
    .map(({ was, is }) => ({ species: is.species, dies: isDead(is), to: is.condition.at(-1) ?? 0, by: was.condition.at(-1)! - (is.condition.at(-1) ?? 0) }))
    .filter(({ dies, by }) => dies || by > HARM)
    .sort((a, b) => Number(b.dies) - Number(a.dies) || b.by - a.by);
  if (!worst) return null;
  const { species, dies, to, by } = worst;
  const who = theOnes(species);
  return { points: dies ? 100 + by : by, says: dies ? `${isColonySpecies(species) ? capital(who) : `Some of ${who}`} die of it.` : `${capital(who)} drop to ${to.toFixed(0)} condition, not ${(to + by).toFixed(0)}.` };
}

/** How a figure an act leaves worse goes, as its two days have it. */
function sayCost({ gauge, side, value }: Out, hours: Hours, edges: Edges): string {
  const goes = `${GAUGES[gauge].name} ${side === 'low' ? 'drops' : 'climbs'} to ${sayWithUnit(gauge, value)}`;
  const out = hours.map((each) => sideOut(gauge, each, edges) === side);
  if (out.at(-1)) return `${goes}${say(gauge, hours.at(-1)) === say(gauge, value) ? ' and stays there' : ` and is ${say(gauge, hours.at(-1))} in two days`}.`;
  return out.lastIndexOf(true) <= DAY ? `${goes} first.` : `${goes} by the second day.`;
}

/** The figure of the water an act leaves worst off, the dead aside, who are told as whom it harms: ending further out of its band than left alone, or brought past its alert line. */
function costOf(state: SimulationState, left: Forecast, after: SimulationState, done: Forecast): Row['cost'] {
  const [was, is] = [edgesOf(state), edgesOf(after)];
  const [worst] = WATER.filter((gauge) => gauge !== 'bodies').flatMap((gauge) => {
    const [otherwise, then] = [beyond(gauge, left[gauge], was), beyond(gauge, done[gauge], is)];
    const scale = widthOf(gauge, is);
    const out = gravest(gauge, done[gauge], is);
    if (!out || scale === null) return [];
    const ends = matters(gauge, secondDay(then) - secondDay(otherwise), scale);
    const peaks = pastEdge(gauge, out.value, is) !== null && out.severity === 'alert' && matters(gauge, Math.max(...then) - Math.max(...otherwise), scale);
    return ends || peaks ? [out] : [];
  }).sort(byGravity);
  return worst ? { says: sayCost(worst, done[worst.gauge], is), severity: worst.severity } : null;
}

/** The name an act's two days are kept under, beside those of the tank left alone. */
export const LEFT = 'left';
export const runName = (reach: Reach): string => JSON.stringify(reach);

/**
 * Every act worth trying on a tank, by what the engine says comes of it. One that
 * harms anyone is not offered for anything, but that against an alert nothing
 * gentler helps the least harmful that does is. Null until all of them have been
 * run; those that could not be are left out.
 */
export function tableOf(tank: LabTank, runs: Record<string, Forecast | null>): Table | null {
  const { state } = tank;
  const reaches = candidatesFor(tank);
  const left = runs[LEFT];
  if (!left || !reaches.every((reach) => runName(reach) in runs)) return null;
  const stopped = stoppedIn(tank);
  const startsBy = ({ hand }: Reach): Row['starts'] => {
    const device = DEVICE_IDS.find((each) => each === hand);
    return !device || isRunning(state, device) ? null : stopped.includes(device) ? 'again' : 'new';
  };
  const rows = reaches.flatMap((reach): Row[] => {
    const done = runs[runName(reach)];
    if (!done) return [];
    const [after, harm] = [reached(state, reach), harmOf(left, done)];
    return [{ reach, title: titleOf(reach, tank), after, done, harm, cost: costOf(state, left, after, done), starts: startsBy(reach), isOffered: !harm }];
  });
  const table = { state, left, concerns: concernsOf(tank, left), rows };
  for (const alarm of table.concerns.filter(({ severity }) => severity === 'alert')) {
    const [least] = rows.filter((row) => !isStocking(row.reach) && helpFor(alarm, table, row) > 0).sort((a, b) => (a.harm?.points ?? 0) - (b.harm?.points ?? 0));
    if (least) least.isOffered = true;
  }
  return table;
}

/** Whether an act brings a figure past its alert line that would have stayed short of it, or further past it. */
export const endangers = ({ cost }: Row): boolean => cost?.severity === 'alert';

/** How much an act asks of whoever does it. */
const ASKS = { again: 0, null: 1, new: 2 } as const;

interface Offer {
  row: Row;
  by: number;
}

const harmless = (a: Offer, b: Offer): number => Number(a.row.harm !== null) - Number(b.row.harm !== null);
const most = (a: Offer, b: Offer): number => b.by - a.by;
const easier = (a: Offer, b: Offer): number => Number(a.row.cost !== null) - Number(b.row.cost !== null) || ASKS[`${a.row.starts}`] - ASKS[`${b.row.starts}`];

/**
 * What to do for something, best first: each hand once, and by the most of it, or a
 * gentler way where that would bring something into danger. Of two as good, one that
 * costs nothing comes before one that does; then starting again what was stopped comes
 * first, and fitting something new last. Where all that would help is refused, the best
 * of that.
 */
export function offersOf(rows: readonly Row[], by: (row: Row) => number): { offers: Offer[]; refused: Row | null } {
  const all = rows.map((row) => ({ row, by: by(row) })).filter((offer) => offer.by > 0).sort(most);
  const offered = all.filter(({ row }) => row.isOffered);
  const ways = [...new Set(offered.map(({ row }) => row.reach.hand))].map((hand) => {
    const [first, ...others] = offered.filter(({ row }) => row.reach.hand === hand).sort((a, b) => harmless(a, b) || most(a, b)) as [Offer, ...Offer[]];
    const gentler = others.find((other) => harmless(first, other) === 0 && !endangers(other.row) && other.by >= GENTLER * first.by);
    return (endangers(first.row) && gentler) || first;
  });
  const best = Math.max(...ways.map((way) => way.by));
  const isLess = (offer: Offer): number => Number(offer.by < (1 - CLEAR) * best);
  const offers = ways.sort((a, b) => harmless(a, b) || isLess(a) - isLess(b) || (isLess(a) === 0 ? easier(a, b) : 0) || most(a, b));
  return { offers, refused: offers.length > 0 ? null : (all[0]?.row ?? null) };
}

export const helpWith = (target: Target, table: Table): ReturnType<typeof offersOf> => offersOf(table.rows.filter(({ reach }) => !isStocking(reach)), (row) => helpFor(target, table, row));

/** Whether what is wrong stands at its alert line or comes to it within two days, or anyone here dies in them. */
export const isDanger = ({ severity }: Concern, { left }: Table): boolean => severity === 'alert' || Object.values(left.lives).some(isDead);

/** The one of what helps that a hand is led to first: against danger the best of it, and else the best that fits nothing new and costs nothing. */
export const leadAmong = (concern: Concern, offers: readonly Offer[], table: Table): Offer | undefined =>
  isDanger(concern, table) ? offers[0] : offers.find(({ row }) => row.starts !== 'new' && !row.harm && !row.cost);
