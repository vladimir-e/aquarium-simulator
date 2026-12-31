import { MW_N, MW_NH3, MW_NO2, MW_NO3 } from '../../index.js';
import { LITERS_PER_GALLON } from '../figures.js';
import type { Stock } from '../tank/hour.js';

/** What an hour moved, as it is read out: nitrogen by its own weight in all three of its forms, so what leaves one is what the next takes in. */
interface Amount {
  unit: string;
  /** Of these to one of the ledger's. */
  per: number;
}

const MG: Amount = { unit: 'mg', per: 1 };
const GRAMS: Amount = { unit: 'mg', per: 1000 };
const DISSOLVED: Amount = { unit: 'mg/L', per: 1 };
const nitrogenIn = (weight: number): Amount => ({ unit: 'mg N', per: MW_N / weight });

export const AMOUNTS: Record<Stock, Amount> = {
  temperature: { unit: '°F', per: 9 / 5 },
  water: { unit: 'gal', per: 1 / LITERS_PER_GALLON },
  oxygen: DISSOLVED,
  co2: DISSOLVED,
  ammonia: nitrogenIn(MW_NH3),
  nitrite: nitrogenIn(MW_NO2),
  nitrate: nitrogenIn(MW_NO3),
  phosphate: MG,
  potassium: MG,
  iron: MG,
  kh: MG,
  gh: MG,
  food: GRAMS,
  waste: GRAMS,
  carrion: GRAMS,
  mulm: GRAMS,
  debris: GRAMS,
};

const TRACE = 'a trace';

/** Two figures of it, or all of its whole ones. */
export function sayFigure(value: number): string {
  if (value === 0) return '0';
  if (value >= 9.95) return value.toFixed(0);
  if (value >= 0.995) return value.toFixed(1);
  const digits = Math.min(4, 1 - Math.floor(Math.log10(value)));
  return Number(value.toFixed(digits)) === 0 ? TRACE : value.toFixed(digits);
}

export const sayAmount = (stock: Stock, amount: number): string => sayFigure(amount * AMOUNTS[stock].per);

export function sayAmountWithUnit(stock: Stock, amount: number): string {
  const said = sayAmount(stock, amount);
  return said === TRACE ? said : `${said} ${AMOUNTS[stock].unit}`.replaceAll(' ', '\u00a0');
}

/** Whether there is a figure to write for it. */
export const shows = (stock: Stock, amount: number): boolean => !['0', TRACE].includes(sayAmount(stock, amount));
