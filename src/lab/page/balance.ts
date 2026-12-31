import { isColonySpecies } from '../../index.js';
import type { ReadingId } from '../../readings/index.js';
import { DAY, capital, uncapital } from '../figures.js';
import { HANDS } from '../hands/index.js';
import { AMOUNTS } from '../lenses/amounts.js';
import { ROWS, causeOf } from '../lenses/causes.js';
import { HARMS } from '../lenses/tolls.js';
import { dayBegan, type Causes, type Tallied } from '../run/days.js';
import { HAND, STOCKS, type Stock } from '../run/hour.js';
import { RECORDED_DAYS } from '../run/sampling.js';
import type { HandId, LabTank } from '../terms.js';
import { isAnimal, type Species } from '../draw/catalogue.js';

/** What each reading that is a stock is, or is made of. One not here holds nothing of its own. */
export const MADE_OF: Partial<Record<ReadingId, readonly Tallied[]>> = {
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
function unitOf(of: Tallied, liters: number): { unit: string; inWords: string; per: number } {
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
  /** Day by day. */
  days: number[];
  /** Of an average day. */
  mean: number;
}

/** What fed a reading and what drained it, over the days on record. */
export interface Balance extends Record<Side, Part[]> {
  unit: string;
  /** The same in a sentence. */
  inWords: string;
  /** Where each day began and ended, the first cut to the days shown. */
  spans: { from: number; until: number }[];
  /** All that came and all that went. */
  came: number;
  went: number;
}

/** Causes told apart on a side. The rest are gathered into one. */
const APART = 4;

const total = (column: readonly number[]): number => column.reduce((sum, amount) => sum + amount, 0);

/** What moved a reading's stocks by cause, each day's as one: what passed from one of them to another moved nothing. */
function movedBy(stocks: readonly Tallied[], { days, state }: LabTank): Record<Side, Causes> {
  const sides: Record<Side, Causes> = { feeds: {}, drains: {} };
  for (const of of stocks) {
    const { per } = unitOf(of, state.tank.capacity);
    for (const side of ['feeds', 'drains'] as const) {
      for (const [cause, column] of Object.entries(days.moved[of][side])) {
        const into = (sides[side][cause] ??= days.ticks.map(() => 0));
        column.forEach((amount, day) => (into[day]! += amount * per));
      }
    }
  }
  if (stocks.length > 1) {
    for (const [cause, fed] of Object.entries(sides.feeds)) {
      const drained = sides.drains[cause];
      if (!drained) continue;
      fed.forEach((amount, day) => {
        const passed = Math.min(amount, drained[day]!);
        fed[day]! -= passed;
        drained[day]! -= passed;
      });
    }
  }
  return sides;
}

function partsOf(causes: Causes, length: number): Part[] {
  const parts = Object.entries(causes)
    .map(([cause, days]): Part => ({ name: rowName(cause), days, mean: total(days) / length }))
    .filter(({ mean }) => sayFigure(mean) !== '0')
    .sort((a, b) => b.mean - a.mean);
  if (parts.length <= APART + 1) return parts;
  const rest = parts.slice(APART);
  const days = rest[0]!.days.map((_, day) => rest.reduce((sum, part) => sum + part.days[day]!, 0));
  return [...parts.slice(0, APART), { name: `${rest.length} others`, days, mean: total(days) / length }];
}

/** Null for a reading that holds no stock, or that no day has passed over yet. */
export function balanceOf(reading: ReadingId, tank: LabTank): Balance | null {
  const stocks = MADE_OF[reading];
  const { days, state } = tank;
  if (!stocks || days.ticks.length === 0) return null;
  const shown = days.ticks.findIndex((tick) => tick > state.tick - RECORDED_DAYS * DAY);
  const spans = days.ticks.slice(shown).map((until) => ({ from: Math.max(0, dayBegan(until)), until }));
  const lasted = Math.max(1, state.tick - spans[0]!.from) / DAY;
  const moved = movedBy(stocks, tank);
  const cut = (causes: Causes): Causes => Object.fromEntries(Object.entries(causes).map(([cause, column]) => [cause, column.slice(shown)]));
  const [feeds, drains] = [partsOf(cut(moved.feeds), lasted), partsOf(cut(moved.drains), lasted)];
  const all = (parts: Part[]): number => parts.reduce((sum, part) => sum + total(part.days), 0);
  return { ...unitOf(stocks[0]!, state.tank.capacity), feeds, drains, spans, came: all(feeds), went: all(drains) };
}

/** A figure of an amount: two that say something, and never a nought that is not one. */
export function sayFigure(value: number): string {
  if (value >= 9.95) return Math.round(value).toLocaleString('en-US');
  if (value === 0) return '0';
  const text = value.toFixed(value >= 0.995 ? 1 : value >= 0.0995 ? 2 : 3);
  return Number(text) === 0 ? '0' : text;
}

export interface Entry {
  name: string;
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
  const stocks = MADE_OF[reading];
  const { days, hour, state } = tank;
  if (!stocks || days.ticks.length === 0) return null;
  const { capacity } = state.tank;
  const [first] = stocks;
  const moved = movedBy(stocks, tank);
  const weight = (cause: string): number => total(moved.feeds[cause] ?? []) + total(moved.drains[cause] ?? []);
  const causes = [...new Set([...Object.keys(moved.feeds), ...Object.keys(moved.drains)])].filter((cause) => weight(cause) > 0).sort((a, b) => weight(b) - weight(a));
  const amounts = new Map<string, number>();
  const by = stocks.every(isStock) ? 'hour' : 'day';
  if (by === 'hour' && hour) {
    for (const of of stocks as readonly Stock[]) {
      const per = AMOUNTS[of].per(capacity);
      const { feeds, drains } = hour.ledgers[of];
      for (const row of feeds) amounts.set(causeOf(row), (amounts.get(causeOf(row)) ?? 0) + row.amount * per);
      for (const row of drains) amounts.set(causeOf(row), (amounts.get(causeOf(row)) ?? 0) - row.amount * per);
    }
  }
  if (by === 'day') {
    const last = Math.max(0, days.ticks.length - (days.ticks.at(-1) === dayBegan(days.ticks.at(-1)!) + DAY ? 1 : 2));
    for (const cause of causes) amounts.set(cause, (moved.feeds[cause]?.[last] ?? 0) - (moved.drains[cause]?.[last] ?? 0));
  }
  const own = by === 'day' ? causes : causes.filter((cause) => !isDeed(cause));
  const entries = own.map((cause): Entry => ({ name: rowName(cause), amount: amounts.get(cause) ?? 0 }));
  const isLong = entries.length > ENTRIES;
  const rest = isLong ? entries.slice(ENTRIES - 1) : [];
  const deeds: Entry[] =
    by === 'day'
      ? []
      : ['keeper', HAND].filter((who) => causes.some((cause) => cause === who || cause.startsWith(`${who}/`))).map((who) => ({ name: ROWS[who]!, amount: (amounts.get(who) ?? 0) / (AMOUNTS[first as Stock].by === 'day' ? DAY : 1) }));
  return {
    heading: by === 'day' ? 'The last whole day, in billions of cells' : `This hour, ${sayRate(first as Stock)}`,
    entries: [...(isLong ? entries.slice(0, ENTRIES - 1) : entries), ...(isLong ? [{ name: `${rest.length} others`, amount: rest.reduce((sum, { amount }) => sum + amount, 0) }] : []), ...deeds],
  };
}

const sayRate = (stock: Stock): string => (AMOUNTS[stock].by === 'hour' ? `${AMOUNTS[stock].unit} an hour` : `in ${AMOUNTS[stock].unit} a day`);

const CONDITION: Partial<Record<ReadingId, (species: Species) => boolean>> = {
  fish_health: (species) => isAnimal(species) && !isColonySpecies(species),
  pest_snail_condition: (species) => species === 'pest_snail',
  nerite_condition: (species) => species === 'nerite',
  cherry_shrimp_condition: (species) => species === 'cherry_shrimp',
  amano_shrimp_condition: (species) => species === 'amano_shrimp',
  plant_cond: (species) => !isAnimal(species),
};

const HARMS_TOLD = 5;
/** Points a harm has to take in a day for a row of its own. */
const LEAST = 0.05;

/** What the last day gave a condition and took from it, an average one of them. Null for a reading that is no condition. */
export function thisDay(reading: ReadingId, { day, state }: LabTank): Ledgered | null {
  const isOne = CONDITION[reading];
  if (!isOne) return null;
  const costs = new Map<string, number>();
  let earned = 0;
  for (const { fares } of day.filter(({ tick }) => tick > state.tick - DAY)) {
    const lived = Object.entries(fares).flatMap(([species, all]) => (isOne(species as Species) ? Object.values(all) : []));
    for (const fare of lived) {
      earned += fare.earned / lived.length;
      for (const [by, points] of Object.entries(fare.costs)) costs.set(by, (costs.get(by) ?? 0) + points / lived.length);
    }
  }
  const harms = [...costs].filter(([, points]) => points >= LEAST).sort((a, b) => b[1] - a[1]).slice(0, HARMS_TOLD);
  if (day.length === 0) return null;
  return { heading: 'Since yesterday, in points', entries: [{ name: 'Surroundings, reserve', amount: earned }, ...harms.map(([by, points]) => ({ name: capital(HARMS[by] ?? by), amount: -points }))] };
}
