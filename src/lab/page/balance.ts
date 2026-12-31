import { isColonySpecies } from '../../index.js';
import type { ReadingId } from '../../readings/index.js';
import { DAY, capital, lasting, uncapital } from '../figures.js';
import { HANDS } from '../hands/index.js';
import { AMOUNTS, sayFigure } from '../lenses/amounts.js';
import { ROWS, causeOf } from '../lenses/causes.js';
import { once } from '../once.js';
import { HELPS, HARMS } from '../lenses/tolls.js';
import { stepBegan, type Causes, type Tallied } from '../run/days.js';
import { HAND, STOCKS, type Stock } from '../run/hour.js';
import type { HandId, LabTank } from '../terms.js';
import { isAnimal, type Species } from '../draw/catalogue.js';

/** The stocks each reading adds up. One not here holds nothing of its own. */
export const HOLDS: Partial<Record<ReadingId, readonly Tallied[]>> = {
  tan: ['ammonia'],
  no2: ['nitrite'],
  no3: ['nitrate'],
  waste: ['waste'],
  bodies: ['carrion'],
  mulm: ['mulm'],
  debris: ['debris'],
  rotting: ['food', 'waste', 'mulm', 'debris'],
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

const isStock = (of: Tallied): of is Stock => (STOCKS as readonly string[]).includes(of);

/** Billions of cells to one of the engine's units, for the bacteria. */
const PER_CELL = 1 / 1000;

const IN_WORDS: Partial<Record<Stock, string>> = { temperature: '°F of warmth', water: 'gallons' };

/** What an amount of a stock is told in, and how many of those one of the engine's comes to. */
export function unitOf(of: Tallied, liters: number): { unit: string; inWords: string; per: number } {
  if (!isStock(of)) return { unit: 'bn', inWords: 'billion cells', per: PER_CELL };
  const { unit, per, by } = AMOUNTS[of];
  return { unit, inWords: IN_WORDS[of] ?? unit, per: per(liters) / (by === 'day' ? DAY : 1) };
}

const DEEDS: Partial<Record<string, string>> = {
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
  removeBodies: 'Bodies out',
};

const BY_YOU = `${HAND}/`;
const BY_KEEPER = 'keeper/';
const isDeed = (cause: string): boolean => cause.startsWith(BY_YOU) || cause.startsWith(BY_KEEPER) || cause === 'keeper' || cause === HAND;

/** A cause as the head of its row: what a keeper did under its own name, and what you did under yours. */
export function rowName(cause: string): string {
  const deed = (by: string): string => {
    const act = cause.slice(by.length);
    return DEEDS[act] ?? HANDS[act as HandId]?.name ?? act;
  };
  if (cause.startsWith(BY_YOU)) return `You: ${uncapital(deed(BY_YOU))}`;
  if (cause.startsWith(BY_KEEPER)) return deed(BY_KEEPER);
  return ROWS[cause] ?? cause;
}

export type Side = 'feeds' | 'drains';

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
  /** The same as a pace: "mg N an hour". */
  paceUnit: string;
  /** The same in a sentence. */
  inWords: string;
  per: 'hour' | 'day';
  /** Where each step began and ended. */
  spans: { from: number; until: number }[];
  deeds: DeedDone[];
  /** All that came and all that went, deeds among it. */
  came: number;
  went: number;
}

/** Causes told apart on a side. The rest are gathered into one. */
const APART = 3;

const total = (column: readonly number[]): number => column.reduce((sum, amount) => sum + amount, 0);

/** What moved a reading's stocks by cause, each step's as one: what passed from one of them to another moved nothing. */
function movedBy(stocks: readonly Tallied[], { days, state }: LabTank): Record<Side, Causes> {
  const sides: Record<Side, Causes> = { feeds: {}, drains: {} };
  for (const of of stocks) {
    const { per } = unitOf(of, state.tank.capacity);
    for (const side of ['feeds', 'drains'] as const) {
      for (const [cause, column] of Object.entries(days.moved[of][side])) {
        const into = (sides[side][cause] ??= days.ticks.map(() => 0));
        column.forEach((amount, step) => (into[step]! += amount * per));
      }
    }
  }
  if (stocks.length > 1) {
    for (const [cause, fed] of Object.entries(sides.feeds)) {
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
function thisHoursPaces(stocks: readonly Stock[], { hour, state }: LabTank): Map<string, number> {
  const paces = new Map<string, number>();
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
      Object.entries(moved[of])
        .filter(([cause]) => !isDeed(cause))
        .map(([cause, column]) => {
          const pace = column.map((amount, step) => (amount * hours) / lasted[step]!);
          return { name: rowName(cause), pace, now: paces ? Math.max(0, (of === 'feeds' ? 1 : -1) * (paces.get(cause) ?? 0)) : (overLastDay(column, spans, false) * DAY) / today };
        })
    );
  const deeds = (['feeds', 'drains'] as const).flatMap((of) =>
    Object.entries(moved[of])
      .filter(([cause]) => isDeed(cause))
      .flatMap(([cause, column]) =>
        column.flatMap((amount, step): DeedDone[] =>
          sayFigure(amount) === '0' ? [] : [{ name: rowName(cause), by: cause.startsWith(HAND) ? 'hand' : 'keeper', tick: spans[step]!.until, side: of, amount }]
        )
      )
  );
  const all = (of: Side): number => Object.values(moved[of]).reduce((sum, column) => sum + total(column), 0);
  const told = unitOf(stocks[0]!, state.tank.capacity);
  return {
    unit: told.unit,
    inWords: told.inWords,
    paceUnit: `${told.unit} ${per === 'day' ? 'a day' : 'an hour'}`,
    per,
    feeds: side('feeds'),
    drains: side('drains'),
    spans,
    deeds: deeds.sort((a, b) => a.tick - b.tick),
    came: all('feeds'),
    went: all('drains'),
  };
}

export interface Entry {
  name: string;
  /** The engine's name for what harmed, where it is a harm. */
  harm?: string;
  /** Over 0 where it fed. */
  amount: number;
}

/** The hour as a short list, or the day for what is told by the day. */
export interface Ledgered {
  heading: string;
  entries: Entry[];
}

const ENTRIES = 8;

/** Its rows are those of the days behind it, so none comes or goes with the hour of the day. */
export function thisHour(reading: ReadingId, tank: LabTank): Ledgered | null {
  const stocks = HOLDS[reading];
  const { days } = tank;
  if (!stocks || days.ticks.length === 0) return null;
  const [first] = stocks;
  const { inWords } = unitOf(first!, tank.state.tank.capacity);
  const moved = movedFor(tank, reading);
  const weight = (cause: string): number => total(moved.feeds[cause] ?? []) + total(moved.drains[cause] ?? []);
  const causes = [...new Set([...Object.keys(moved.feeds), ...Object.keys(moved.drains)])].filter((cause) => weight(cause) > 0).sort((a, b) => weight(b) - weight(a));
  const isHourly = perOf(stocks) === 'hour' && stocks.every(isStock);
  const spans = spansOf(days);
  const lasted = recordedIn(spans);
  const lastDay = (cause: string): number => overLastDay(moved.feeds[cause], spans, isDeed(cause)) - overLastDay(moved.drains[cause], spans, isDeed(cause));
  const amounts = isHourly ? thisHoursPaces(stocks, tank) : new Map(causes.map((cause) => [cause, lastDay(cause)]));
  const entries = causes.filter((cause) => !isDeed(cause)).map((cause): Entry => ({ name: rowName(cause), amount: amounts.get(cause) ?? 0 }));
  const isLong = entries.length > ENTRIES;
  const rest = isLong ? entries.slice(ENTRIES - 1) : [];
  const doneBy = (who: string): string[] => causes.filter((cause) => cause === who || cause.startsWith(`${who}/`));
  const deeds = ['keeper', HAND].filter((who) => doneBy(who).length > 0).map((who): Entry => ({ name: ROWS[who]!, amount: isHourly ? (amounts.get(who) ?? 0) : total(doneBy(who).map((cause) => amounts.get(cause) ?? 0)) }));
  return {
    heading: isHourly ? `This hour, ${AMOUNTS[first as Stock].unit} an hour` : `${lasted < DAY ? `The last ${lasting(lasted)}` : 'The last day'}, in ${isStock(first!) ? inWords : 'billions of cells'}`,
    entries: [...(isLong ? entries.slice(0, ENTRIES - 1) : entries), ...(isLong ? [{ name: `${rest.length} others`, amount: rest.reduce((sum, { amount }) => sum + amount, 0) }] : []), ...deeds],
  };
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

/** What helped a condition and what hurt it, the most telling first on each side. */
export function movedPoints(gains: Iterable<readonly [by: string, points: number]>, costs: Iterable<readonly [by: string, points: number]>, nameOf = (harm: string): string => (harm in HELPS ? `${HARMS[harm]!}, out of range` : (HARMS[harm] ?? harm))): Entry[] {
  const [helps, hurts] = [
    [...gains].map(([by, points]): Entry => ({ name: capital(HELPS[by] ?? by), amount: points })),
    [...costs].map(([by, points]): Entry => ({ name: capital(nameOf(by)), harm: by, amount: -points })),
  ].map((side) => side.sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount)));
  const all = [...helps!, ...hurts!];
  const told = all.filter(({ amount }) => Math.abs(amount) >= LEAST);
  const rest = all.reduce((sum, { amount }) => sum + (Math.abs(amount) >= LEAST ? 0 : amount), 0);
  return Math.abs(rest) >= LEAST ? [...told, { name: 'All the rest', amount: rest }] : told;
}

/** The last day of a condition by what gave to it and what took from it, an average one of them. Null for a reading that is no condition. */
export function thisDay(reading: ReadingId, { day, state }: LabTank): Ledgered | null {
  const isOne = CONDITION[reading];
  if (!isOne || day.length === 0) return null;
  const [gains, costs] = [new Map<string, number>(), new Map<string, number>()];
  for (const { fares } of day.filter(({ tick }) => tick > state.tick - DAY)) {
    const lived = Object.entries(fares).flatMap(([species, all]) => (isOne(species as Species) ? Object.values(all) : []));
    const share = (into: Map<string, number>, of: Record<string, number>): void => {
      for (const [by, points] of Object.entries(of)) into.set(by, (into.get(by) ?? 0) + points / lived.length);
    };
    for (const fare of lived) {
      share(gains, fare.gains);
      share(costs, fare.costs);
    }
  }
  return { heading: 'Since yesterday, in points', entries: movedPoints(gains, costs) };
}
