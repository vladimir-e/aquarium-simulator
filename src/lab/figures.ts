import { getHourOfDay, type SimulationState } from '../index.js';
import { dayOf } from '../keeper/index.js';

/** Hours in one. */
export const DAY = 24;

export const LITERS_PER_GALLON = 3.785412;

export const inGallons = (liters: number): number => liters / LITERS_PER_GALLON;
export const gallons = (liters: number, digits = 0): string => `${inGallons(liters).toFixed(digits)} gal`;

export const fahrenheit = (celsius: number): number => (celsius * 9) / 5 + 32;
export const celsius = (degrees: number): number => ((degrees - 32) * 5) / 9;

const DAYS_PER_MONTH = 30.4;
const counted = (n: number, unit: string): string => `${n} ${unit}${n === 1 ? '' : 's'}`;

export function age(ticks: number): string {
  const days = Math.floor(ticks / DAY);
  if (days < 1) return 'new';
  if (days < 14) return counted(days, 'day');
  if (days < 60) return counted(Math.floor(days / 7), 'week');
  const months = Math.round(days / DAYS_PER_MONTH);
  return months < 24 ? counted(months, 'month') : counted(Math.floor(months / 12), 'year');
}

export const hourName = (hour: number): string => `${hour % 12 || 12} ${hour % DAY < 12 ? 'am' : 'pm'}`;

export const clockTime = (state: SimulationState): string => hourName(getHourOfDay(state)).replace(' ', ':00 ');

export function ago(hours: number): string {
  if (hours < 1) return 'just now';
  return hours < 2 * DAY ? `${hours} h ago` : `${Math.floor(hours / DAY)} days ago`;
}

/** A stretch of hours in a sentence: by the hour for two days, and by the day after. */
export const lasting = (hours: number): string => (hours < 2 * DAY ? counted(Math.max(1, hours), 'hour') : counted(Math.floor(hours / DAY), 'day'));

export const day = (state: SimulationState): number => dayOf(state.tick);

export const listed = (parts: readonly string[]): string => (parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : (parts[0] ?? ''));

const isFormula = (text: string): boolean => /^(p?[A-Z]{2}|pH)/.test(text);

/** A sentence starts on a capital, but for one that starts on pH. */
export const capital = (text: string): string => (isFormula(text) ? text : text[0]!.toUpperCase() + text.slice(1));

/** A title or a name inside a sentence, a formula as it is written. */
export const uncapital = (text: string): string => (isFormula(text) ? text : text[0]!.toLowerCase() + text.slice(1));

export const total = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0);
export const mean = (values: readonly number[]): number => total(values) / (values.length || 1);

/** Pixels to the tenth of one: finer than any screen shows, and short in a path. */
export const tenth = (pixels: number): number => Math.round(pixels * 10) / 10;
