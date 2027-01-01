import { MW_N, MW_NH3, MW_NO2, MW_NO3, getDkh } from '../../index.js';
import { DAY, inGallons } from '../figures.js';
import type { Stock } from '../run/hour.js';

/** What an hour moved, as a keeper reads it: nitrogen by its own weight in all three of its forms, so what leaves one is what the next takes in. */
interface Amount {
  unit: string;
  /** How the unit goes on in a sentence, where it is not the unit itself. */
  inWords?: string;
  /** What of it is weighed, where that is not all of it. */
  as?: string;
  /** Of these to one of the ledger's, in a tank of so many liters. */
  per: (liters: number) => number;
  /** What moves too slowly to read by the hour is read at the day's pace. */
  by: 'hour' | 'day';
}

const hourly = (unit: string, per: number): Amount => ({ unit, per: () => per, by: 'hour' });
const nitrogenIn = (weight: number): Amount => ({ ...hourly('mg', MW_N / weight), as: 'as nitrogen' });
const degrees = (unit: string): Amount => ({ unit, per: (liters) => getDkh(1, liters) * DAY, by: 'day' });

const MG = hourly('mg', 1);
const GRAMS = hourly('mg', 1000);
const DISSOLVED = hourly('mg/L', 1);

export const AMOUNTS: Record<Stock, Amount> = {
  temperature: hourly('°F', 9 / 5),
  water: { unit: 'gal', inWords: 'gallons', per: () => inGallons(DAY), by: 'day' },
  oxygen: DISSOLVED,
  co2: DISSOLVED,
  ammonia: nitrogenIn(MW_NH3),
  nitrite: nitrogenIn(MW_NO2),
  nitrate: nitrogenIn(MW_NO3),
  phosphate: MG,
  potassium: MG,
  iron: MG,
  kh: degrees('dKH'),
  gh: degrees('dGH'),
  food: GRAMS,
  waste: GRAMS,
  carrion: GRAMS,
  mulm: GRAMS,
  debris: GRAMS,
};

/** A figure of an amount, wherever one is told: two that say something, or all of its whole ones, and never a nought that is not one. */
export function sayFigure(value: number): string {
  if (value >= 9.95) return Math.round(value).toLocaleString('en-US');
  const text = value.toFixed(value >= 0.995 ? 1 : value >= 0.0995 ? 2 : 3);
  return Number(text) === 0 ? '0' : text;
}

/** What an hour moved that is worth a word of its own. */
const WORTH_A_WORD = 0.005;

/** What was done in one go keeps no pace, and is read as all it came to. */
export interface Done {
  isOnce?: boolean;
}

/** The figure for what an hour moved; null where it is too little for one. */
export function sayAmount(stock: Stock, amount: number, liters: number, { isOnce }: Done = {}): string | null {
  const { per, by } = AMOUNTS[stock];
  const told = (amount * per(liters)) / (isOnce && by === 'day' ? DAY : 1);
  return told < WORTH_A_WORD ? null : sayFigure(told);
}

export const rateUnit = (stock: Stock, { isOnce }: Done = {}): string => `${AMOUNTS[stock].unit}${isOnce ? '' : AMOUNTS[stock].by === 'hour' ? '/h' : '/day'}`;

/** The same in a sentence. */
export function sayAmountInWords(stock: Stock, amount: number, liters: number, done: Done = {}): string {
  const said = sayAmount(stock, amount, liters, done);
  const { unit, inWords = unit } = AMOUNTS[stock];
  return said === null ? 'almost none' : `${said}\u00a0${inWords}`;
}

export const sayPeriod = (stock: Stock): string => (AMOUNTS[stock].by === 'hour' ? 'in the last hour' : 'a day');
