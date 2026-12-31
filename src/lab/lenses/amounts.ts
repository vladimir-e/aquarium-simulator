import { MW_N, MW_NH3, MW_NO2, MW_NO3, getDkh } from '../../index.js';
import { LITERS_PER_GALLON } from '../figures.js';
import type { Stock } from '../tank/hour.js';

/** What an hour moved, as a keeper reads it: nitrogen by its own weight in all three of its forms, so what leaves one is what the next takes in. */
interface Amount {
  unit: string;
  /** How the unit goes on in a sentence, where it is not the unit itself. */
  inWords?: string;
  /** Of these to one of the ledger's, in a tank of so many liters. */
  per: (liters: number) => number;
  /** What moves too slowly to read by the hour is read at the day's pace. */
  by: 'hour' | 'day';
}

const hourly = (unit: string, per: number, inWords?: string): Amount => ({ unit, per: () => per, by: 'hour', ...(inWords && { inWords }) });
const nitrogenIn = (weight: number): Amount => hourly('mg N', MW_N / weight, 'mg');
const degrees = (unit: string): Amount => ({ unit, per: (liters) => getDkh(1, liters) * 24, by: 'day' });

const MG = hourly('mg', 1);
const GRAMS = hourly('mg', 1000);
const DISSOLVED = hourly('mg/L', 1);

export const AMOUNTS: Record<Stock, Amount> = {
  temperature: hourly('°F', 9 / 5),
  water: { unit: 'gal', inWords: 'gallons', per: () => 24 / LITERS_PER_GALLON, by: 'day' },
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

/** Two figures of it, or all of its whole ones, and nothing past the second decimal. */
function sayFigure(value: number): string {
  if (value >= 9.95) return value.toFixed(0);
  return value.toFixed(value >= 0.995 ? 1 : 2);
}

/** What was done in one go keeps no pace, and is read as all it came to. */
export interface Done {
  isOnce?: boolean;
}

/** The figure for what an hour moved; null where it is too little for one. */
export function sayAmount(stock: Stock, amount: number, liters: number, { isOnce }: Done = {}): string | null {
  const { per, by } = AMOUNTS[stock];
  const said = sayFigure((amount * per(liters)) / (isOnce && by === 'day' ? 24 : 1));
  return Number(said) === 0 ? null : said;
}

export const rateUnit = (stock: Stock, { isOnce }: Done = {}): string => `${AMOUNTS[stock].unit}${isOnce ? '' : AMOUNTS[stock].by === 'hour' ? '/h' : '/day'}`;

/** The same in a sentence. */
export function sayAmountInWords(stock: Stock, amount: number, liters: number, done: Done = {}): string {
  const said = sayAmount(stock, amount, liters, done);
  const { unit, inWords = unit } = AMOUNTS[stock];
  return said === null ? 'almost none' : `${said}\u00a0${inWords}`;
}

export const sayPeriod = (stock: Stock): string => (AMOUNTS[stock].by === 'hour' ? 'in the last hour' : 'a day');
