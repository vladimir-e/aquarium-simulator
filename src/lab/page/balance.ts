import { isColonySpecies, type Harm } from '../../index.js';
import type { Chore } from '../../keeper/index.js';
import { ROTTING, type ReadingId } from '../../readings/index.js';
import { DAY, capital, total, uncapital } from '../figures.js';
import { HANDS } from '../hands/index.js';
import { AMOUNTS, sayFigure } from '../lenses/amounts.js';
import { sayRow } from '../lenses/causes.js';
import { limitsOf, isEdged, sayPast } from '../lenses/limits.js';
import type { Cost, Lived } from '../lenses/condition.js';
import { speciesHeld } from '../lenses/species.js';
import { once } from '../once.js';
import { HELPS, HARMS } from '../lenses/tolls.js';
import type { Fare } from '../run/day.js';
import { columnsOf, stepBegan, type Causes, type DeedName, type Entered, type Tallied } from '../run/days.js';
import { HAND, TOLD_STOCKS, causeOf, toldOf, type Stock } from '../run/hour.js';
import type { HandId, LabTank } from '../terms.js';
import { isAnimal, type Species } from '../draw/catalogue.js';

export type Side = 'feeds' | 'drains';

/** The stocks each reading adds up. One not here holds nothing of its own. */
export const HOLDS: Partial<Record<ReadingId, readonly Tallied[]>> = {
  tan: ['ammonia'],
  no2: ['nitrite'],
  no3: ['nitrate'],
  waste: ['waste'],
  bodies: ['carrion'],
  mulm: ['mulm'],
  debris: ['debris'],
  rotting: ROTTING,
  aob: ['nitrosomonas', 'comammox'],
  nitrosomonas: ['nitrosomonas'],
  comammox: ['comammox'],
  media_aob: ['mediaAob'],
  nob: ['nob'],
  media_nob: ['mediaNob'],
  o2: ['oxygen'],
  co2: ['co2'],
  kh: ['kh'],
  gh: ['gh'],
  temp: ['temperature'],
  level: ['water'],
  po4: ['phosphate'],
  k: ['potassium'],
  fe: ['iron'],
  food: ['food'],
};

const isStock = (of: Tallied): of is Stock => (TOLD_STOCKS as readonly string[]).includes(of);

/** Billions of cells to one of the engine's units, for the bacteria. */
const PER_CELL = 1 / 1000;

/** What an amount of a stock is told in, and how many of those one of the engine's comes to. */
export function unitOf(of: Tallied, liters: number): { unit: string; as?: string; per: number } {
  if (!isStock(of)) return { unit: 'bn', per: PER_CELL };
  const { unit, as, per, by } = AMOUNTS[of];
  return { unit, ...(as && { as }), per: per(liters) / (by === 'day' ? DAY : 1) };
}

type ActId = HandId | Chore['type'];

/** What was done, where its hand's own name does not do or no hand has it. */
const DEEDS: Partial<Record<HandId, string>> & Record<Exclude<ActId, HandId>, string> = {
  waterChange: 'Water change',
  topOff: 'Top-off',
  feed: 'Feeding',
  dose: 'Fertilizer',
  rootTab: 'Root tabs',
  doseAmmonia: 'Bottled ammonia',
  filterClean: 'Filter rinse',
  mediaSwap: 'New media',
  scrubAlgae: 'Glass scrub',
  trimPlants: 'Trim',
  thinPlanting: 'Thinning',
  rescape: 'Rescape',
  resetHardscape: 'Stone and wood reset',
  layBed: 'New bed',
  removeBodies: 'Bodies out',
  setDevice: 'Device change',
  cutPower: 'Power cut',
  setRoom: 'Room change',
  setTap: 'Tap change',
  setLogLimit: 'Log limit',
};

const isAct = (name: Entered): name is DeedName => name.startsWith(`${HAND}/`) || name.startsWith('keeper/');
const isDeed = (name: Entered): boolean => isAct(name) || name === 'keeper' || name === HAND;

/** The head of a row on a side: a cause's, what a keeper did under its own name, and what you did under yours. */
export function rowName(name: Entered, side: Side = 'drains'): string {
  if (!isAct(name)) return sayRow(toldOf(name), side);
  const [by, act] = name.split('/') as [string, ActId];
  const deed = DEEDS[act] ?? HANDS[act as HandId].name;
  return by === HAND ? `You: ${uncapital(deed)}` : deed;
}

/** One cause, or the smallest of them together, over the days shown. */
export interface Part {
  name: string;
  /** Its pace in each step, in the balance's unit. */
  pace: number[];
  /** Its pace in the hour behind the tank, or over the day for what is told by the day. */
  now: number;
}

/** Something done to a stock in one go: it has no pace, and is told as all it came to. */
export interface DeedDone {
  name: string;
  by: 'hand' | 'keeper';
  tick: number;
  side: Side;
  amount: number;
}

/** What fed a reading and what drained it, over the days on record. */
export interface Balance extends Record<Side, Part[]> {
  unit: string;
  /** The same as a pace, and what of it is weighed where that is not all: "mg an hour, as nitrogen". */
  paceUnit: string;
  as?: string;
  per: 'hour' | 'day';
  /** Where each step began and ended. */
  spans: { from: number; until: number }[];
  deeds: DeedDone[];
}

/** Causes told apart on a side. The rest are gathered into one. */
const APART = 3;

/** What moved a reading's stocks by cause, each step's as one: what passed from one of them to another moved nothing. */
function movedBy(stocks: readonly Tallied[], { days, state }: LabTank): Record<Side, Causes> {
  const sides: Record<Side, Causes> = { feeds: {}, drains: {} };
  for (const of of stocks) {
    const { per } = unitOf(of, state.tank.capacity);
    for (const side of ['feeds', 'drains'] as const) {
      for (const [cause, column] of columnsOf(days.moved[of][side])) {
        const into = (sides[side][cause] ??= days.ticks.map(() => 0));
        column.forEach((amount, step) => (into[step]! += amount * per));
      }
    }
  }
  if (stocks.length > 1) {
    for (const [cause, fed] of columnsOf(sides.feeds)) {
      const drained = sides.drains[cause];
      if (!drained) continue;
      fed.forEach((amount, step) => {
        const passed = Math.min(amount, drained[step]!);
        fed[step]! -= passed;
        drained[step]! -= passed;
      });
    }
  }
  return sides;
}

const movedFor = once((tank: LabTank, reading: ReadingId): Record<Side, Causes> => movedBy(HOLDS[reading]!, tank));

/** The share of a side a cause has to have for a place in it. */
const COUNTS = 0.002;

function gathered(all: Part[]): Part[] {
  const least = COUNTS * all.reduce((sum, { pace }) => sum + total(pace), 0);
  const parts = all.filter(({ pace }) => total(pace) > least).sort((a, b) => total(b.pace) - total(a.pace));
  if (parts.length <= APART + 1) return parts;
  const rest = parts.slice(APART);
  const pace = rest[0]!.pace.map((_, step) => rest.reduce((sum, part) => sum + part.pace[step]!, 0));
  return [...parts.slice(0, APART), { name: `${rest.length} others`, pace, now: rest.reduce((sum, { now }) => sum + now, 0) }];
}

/** The hour's own pace of each cause, fed over 0. */
function thisHoursPaces(stocks: readonly Stock[], { hour, state }: LabTank): Map<Entered, number> {
  const paces = new Map<Entered, number>();
  if (!hour) return paces;
  for (const of of stocks) {
    const per = AMOUNTS[of].per(state.tank.capacity);
    const { feeds, drains } = hour.ledgers[of];
    for (const row of feeds) paces.set(causeOf(row), (paces.get(causeOf(row)) ?? 0) + row.amount * per);
    for (const row of drains) paces.set(causeOf(row), (paces.get(causeOf(row)) ?? 0) - row.amount * per);
  }
  return paces;
}

/** What a column came to in the last day, or in all of a younger tank's: of the step the day began in, the share that is in it. */
function overLastDay(column: readonly number[] = [], spans: Balance['spans'], isWhole: boolean): number {
  const began = spans.at(-1)!.until - DAY;
  return column.reduce((sum, amount, step) => {
    const { from, until } = spans[step]!;
    if (until <= began) return sum;
    return sum + (isWhole || from >= began ? amount : (amount * (until - began)) / (until - from));
  }, 0);
}

const spansOf = ({ ticks }: LabTank['days']): Balance['spans'] => ticks.map((until) => ({ from: Math.max(0, stepBegan(until)), until }));

/** Hours of the last day on record. */
const recordedIn = (spans: Balance['spans']): number => Math.min(DAY, spans.at(-1)!.until - spans[0]!.from);

const perOf = (stocks: readonly Tallied[]): Balance['per'] => (stocks.every(isStock) ? AMOUNTS[stocks[0] as Stock].by : 'day');

/** Null for a reading that holds no stock, or that no hour has passed over yet. */
export function balanceOf(reading: ReadingId, tank: LabTank): Balance | null {
  const stocks = HOLDS[reading];
  const { days, state } = tank;
  if (!stocks || days.ticks.length === 0) return null;
  const spans = spansOf(days);
  const lasted = spans.map(({ from, until }) => Math.max(1, until - from));
  const moved = movedFor(tank, reading);
  const per = perOf(stocks);
  const hours = per === 'day' ? DAY : 1;
  const paces = per === 'hour' && stocks.every(isStock) ? thisHoursPaces(stocks, tank) : null;
  const today = Math.max(1, recordedIn(spans));
  const side = (of: Side): Part[] =>
    gathered(
      columnsOf(moved[of])
        .filter(([cause]) => !isDeed(cause))
        .map(([cause, column]) => {
          const pace = column.map((amount, step) => (amount * hours) / lasted[step]!);
          return { name: rowName(cause, of), pace, now: paces ? Math.max(0, (of === 'feeds' ? 1 : -1) * (paces.get(cause) ?? 0)) : (overLastDay(column, spans, false) * DAY) / today };
        })
    );
  const deeds = (['feeds', 'drains'] as const).flatMap((of) =>
    columnsOf(moved[of])
      .filter(([cause]) => isDeed(cause))
      .flatMap(([cause, column]) =>
        column.flatMap((amount, step): DeedDone[] =>
          sayFigure(amount) === '0' ? [] : [{ name: rowName(cause, of), by: cause.startsWith(HAND) ? 'hand' : 'keeper', tick: spans[step]!.until, side: of, amount }]
        )
      )
  );
  const told = unitOf(stocks[0]!, state.tank.capacity);
  return {
    unit: told.unit,
    paceUnit: `${told.unit} ${per === 'day' ? 'a day' : 'an hour'}`,
    ...(told.as && { as: told.as }),
    per,
    feeds: side('feeds'),
    drains: side('drains'),
    spans,
    deeds: deeds.sort((a, b) => a.tick - b.tick),
  };
}

export interface Entry {
  name: string;
  /** The engine's name for what harmed, where it is a harm. */
  harm?: Harm;
  /** Over 0 where it helped. */
  amount: number;
}

const CONDITION: Partial<Record<ReadingId, (species: Species) => boolean>> = {
  fish_health: (species) => isAnimal(species) && !isColonySpecies(species),
  pest_snail_condition: (species) => species === 'pest_snail',
  nerite_condition: (species) => species === 'nerite',
  cherry_shrimp_condition: (species) => species === 'cherry_shrimp',
  amano_shrimp_condition: (species) => species === 'amano_shrimp',
  plant_cond: (species) => !isAnimal(species),
};

/** Whose condition a reading is; undefined for one that is no condition. */
export const isConditionOf = (reading: ReadingId): ((species: Species) => boolean) | undefined => CONDITION[reading];

/** Points in a day for a row of its own. What is less goes in with the rest, so the rows add up to what the day did. */
const LEAST = 0.05;

/** What a harm is called to some species: by the edge it is past where they share one. */
export function nameOfHarm(harm: Harm, kinds: readonly Species[], tank: Lived): string {
  const said = new Set(kinds.flatMap((species) => limitsOf(tank, species).filter((limit) => limit.harm === harm && isEdged(limit)).map(sayPast)));
  const [only] = said;
  return said.size === 1 ? only! : harm in HELPS ? `${HARMS[harm]}, out of range` : HARMS[harm];
}

/** What helped a condition and what hurt it, the most telling first on each side. */
export function movedPoints(gains: readonly Cost<string>[], costs: readonly Cost[], nameOf = (harm: Harm): string => HARMS[harm]): Entry[] {
  const [helps, hurts] = [
    gains.map(({ by, points }): Entry => ({ name: capital(HELPS[by] ?? by), amount: points })),
    costs.map(({ by, points }): Entry => ({ name: capital(nameOf(by)), harm: by, amount: -points })),
  ].map((side) => side.sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount)));
  const all = [...helps!, ...hurts!];
  const told = all.filter(({ amount }) => Math.abs(amount) >= LEAST);
  const rest = all.reduce((sum, { amount }) => sum + (Math.abs(amount) >= LEAST ? 0 : amount), 0);
  return Math.abs(rest) >= LEAST ? [...told, { name: 'All the rest', amount: rest }] : told;
}

/** What an average one of those a condition is of went through in its last day, by what helped it and what hurt it. Null for a reading that is no condition. */
export function thisDay(reading: ReadingId, tank: LabTank): Entry[] | null {
  const { day, state } = tank;
  const isOne = CONDITION[reading];
  if (!isOne) return null;
  const hours = day
    .filter(({ tick }) => tick > state.tick - DAY)
    .map(({ fares }) => Object.entries(fares).flatMap(([species, all]) => (isOne(species as Species) ? Object.values(all) : [])));
  const shared = <By extends string>(side: (fare: Fare) => Partial<Record<By, number>>): Cost<By>[] => {
    const all = new Map<By, number>();
    for (const lived of hours) {
      for (const fare of lived) for (const [by, points] of Object.entries(side(fare)) as [By, number][]) all.set(by, (all.get(by) ?? 0) + points / lived.length);
    }
    return [...all].map(([by, points]) => ({ by, points }));
  };
  const paid = (harm: Harm): Species[] => speciesHeld(tank).flatMap(({ species }) => (isOne(species) && day.some(({ fares }) => Object.values(fares[species] ?? {}).some(({ costs: own }) => (own[harm] ?? 0) > 0)) ? [species] : []));
  return movedPoints(shared(({ gains }) => gains), shared(({ costs }) => costs), (harm) => nameOfHarm(harm, paid(harm), tank));
}
