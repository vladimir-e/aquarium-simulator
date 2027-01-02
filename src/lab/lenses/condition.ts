import type { Fish, Harm, SimulationState } from '../../index.js';
import type { Species } from '../draw/catalogue.js';
import { edgesOf, severityOf, type Severity } from '../bands/bands.js';
import { reserveIn } from '../bands/gauges.js';
import { DAY, mean, total } from '../figures.js';
import { rationOf } from '../hands/feeding.js';
import { gainedIn, lostIn, type Fare } from '../run/day.js';
import type { LabTank } from '../terms.js';
import { once } from '../once.js';

/** Points a condition has to gain or lose in a day to be going anywhere. */
const GOING = 1;

export type Lived = Pick<LabTank, 'state' | 'day'>;

interface One {
  id: string;
  condition: number;
}

/** Everyone of a species, a colony as one. */
const onesOf = ({ fish, colonies, plants }: SimulationState, species: Species): One[] => [
  ...fish.filter((one) => one.species === species).map(({ id, health }) => ({ id, condition: health })),
  ...colonies.filter((one) => one.species === species).map(({ condition }) => ({ id: species, condition })),
  ...plants.filter((one) => one.species === species).map(({ id, condition }) => ({ id, condition })),
];

export const conditionsOf = (state: SimulationState, species: Species): number[] => onesOf(state, species).map(({ condition }) => condition);

/** Points, and the engine's name for what took them. */
export interface Cost<By extends string = Harm> {
  by: By;
  points: number;
}

/** What the last day took from the condition of one, and what it gave back, in points. */
export interface Toll {
  /** Hours since its record begins: a day, or fewer for one that came later. */
  hours: number;
  /** Largest first. */
  costs: Cost[];
  /** What gave it back, largest first, by the names a fare has them under. */
  gains: Cost<string>[];
  earned: number;
  /** What its surroundings would have given one with everything missing. */
  offered: number;
  /** What it earned less all it lost. */
  net: number;
  course: Course | null;
}

export type Course = 'falling' | 'settling' | 'steady' | 'mending';

/** Which way its hours took one. Less than a day of them shows a fall and no more: the rest may be the hour of the day. */
function wayOf(hours: number, net: number, isFalling: boolean): Course | null {
  if (isFalling) return 'falling';
  if (hours < DAY) return null;
  return net <= -GOING ? 'settling' : net >= GOING ? 'mending' : 'steady';
}

/** Every hour of its last day on record of one of a species, oldest first. */
export const lastDayOf = ({ state, day }: Lived, species: Species, id: string): (Fare & { tick: number; isFalling: boolean })[] =>
  day.flatMap(({ tick, fares }) => {
    const fare = tick > state.tick - DAY ? fares[species]?.[id] : undefined;
    return fare ? [{ tick, ...fare }] : [];
  });

/** What a fish ate in each hour of its last day on record, as a share of its day's ration. */
export function mealsOf(tank: Lived, fish: Fish): { tick: number; share: number }[] {
  const ration = rationOf(tank.state, [fish]);
  return lastDayOf(tank, fish.species, fish.id).map(({ tick, ate = {} }) => ({ tick, share: total(Object.values(ate)) / ration }));
}

/** The share of its day's ration a fish has to find in an hour to have eaten in it. */
const CRUMB = 0.01;

/** The tick a fish last ate at, whoever fed it; null where it found nothing in its last day on record. */
export const lastAte = (tank: Lived, fish: Fish): number | null => mealsOf(tank, fish).filter(({ share }) => share >= CRUMB).at(-1)?.tick ?? null;

/** How many of a species the fish here eat in a day, by the pace of its last on record. */
export function preyedOn({ state, day }: Lived, species: Species): number {
  const hours = day.flatMap(({ tick, fares }) => (tick > state.tick - DAY && fares[species] ? [Object.values(fares[species]).reduce((sum, { preyed = 0 }) => sum + preyed, 0)] : []));
  return DAY * mean(hours);
}

/** Days between two that are eaten past which nobody would notice. */
const SELDOM = 60;

/** The same in words; null where next to none are. */
export function sayPreyed(aDay: number): string | null {
  if (aDay * SELDOM < 1) return null;
  const days = Math.round(1 / aDay);
  if (days > 1) return `about one every ${days} days`;
  return `about ${aDay < 1.5 ? 'one' : Math.round(aDay)} a day`;
}

function weighed(tank: Lived, species: Species, id: string): Toll | null {
  const { state } = tank;
  const lived = lastDayOf(tank, species, id);
  const [first] = lived;
  if (!first) return null;
  const summed = <By extends string>(side: (fare: Fare) => Partial<Record<By, number>>): Cost<By>[] => {
    const all = new Map<By, number>();
    for (const hour of lived) for (const [by, points] of Object.entries(side(hour)) as [By, number][]) all.set(by, (all.get(by) ?? 0) + points);
    return [...all].map(([by, points]) => ({ by, points })).sort((a, b) => b.points - a.points);
  };
  const hours = state.tick - first.tick + 1;
  const net = lived.reduce((sum, hour) => sum + gainedIn(hour) - lostIn(hour), 0);
  return {
    hours,
    costs: summed(({ costs }) => costs),
    gains: summed(({ gains }) => gains),
    earned: lived.reduce((sum, hour) => sum + gainedIn(hour), 0),
    offered: lived.reduce((sum, { offered = 0 }) => sum + offered, 0),
    net,
    course: wayOf(hours, net, lived.at(-1)!.isFalling),
  };
}

const tolls = once((tank: Lived, species: Species) => {
  const ids = new Set(tank.day.flatMap(({ fares }) => Object.keys(fares[species] ?? {})));
  return new Map([...ids].map((id) => [id, weighed(tank, species, id)]));
});

/** Null for one no hour has passed over. */
export const tollOn = (tank: Lived, species: Species, id: string): Toll | null => tolls(tank, species).get(id) ?? null;

/** What each of a species went through, weakest first; null for one no hour has passed over. */
export const tollsOf = (tank: Lived, species: Species): (Toll | null)[] =>
  onesOf(tank.state, species)
    .sort((a, b) => a.condition - b.condition)
    .map(({ id }) => tollOn(tank, species, id));

/** The one a species is judged by. */
export interface Judge extends One {
  toll: Toll;
  isWeakest: boolean;
}

/**
 * The weakest of those falling; where nobody is, the weakest whose course can be
 * told, by its own hours, so nobody who comes or goes moves it; where none can,
 * the weakest with an hour on record.
 */
export const judgeOf = once((tank: Lived, species: Species): Judge | null => {
  const all = onesOf(tank.state, species).sort((a, b) => a.condition - b.condition);
  const judges = all.flatMap((one, i): Judge[] => {
    const toll = tollOn(tank, species, one.id);
    return toll ? [{ ...one, toll, isWeakest: i === 0 || one.condition === all[0]!.condition }] : [];
  });
  return judges.find(({ toll }) => toll.course === 'falling') ?? judges.find(({ toll }) => toll.course !== null) ?? judges[0] ?? null;
});

export const courseOf = (tank: Lived, species: Species): Course | null => judgeOf(tank, species)?.toll.course ?? null;

/** How many of a species are falling. One no hour has passed over is not. */
export function fallingAmong(tank: Lived, species: Species): 'one' | 'some' | 'all' {
  const tolls = tollsOf(tank, species);
  const falling = tolls.filter((toll) => toll?.course === 'falling').length;
  return falling === tolls.length ? 'all' : falling === 1 ? 'one' : 'some';
}

/** The one a species is read on: the one it is judged by, or its weakest where no hour has passed over any; null where none of it lives here. */
export const memberOf = (tank: Lived, species: Species): string | null =>
  judgeOf(tank, species)?.id ?? onesOf(tank.state, species).reduce<One | null>((a, b) => (a && a.condition <= b.condition ? a : b), null)?.id ?? null;

/** % of its reserve the hungriest of an animal species has left; null for a plant, that lives on little of its own. */
export function reserveOf({ state: { fish, colonies } }: Pick<Lived, 'state'>, species: Species): number | null {
  const all = [...fish, ...colonies].filter((one) => one.species === species).map(reserveIn);
  return all.length === 0 ? null : Math.min(...all);
}

/** How hungry a species is, by the band the reserve of all the fish is held to. */
export const hungerOf = (tank: Lived, species: Species): Severity => severityOf('fishFed', reserveOf(tank, species), edgesOf(tank.state)) ?? 'safe';
