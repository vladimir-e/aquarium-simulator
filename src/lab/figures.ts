import { getHourOfDay, type SimulationState } from '../index.js';
import { dayOf } from '../keeper/index.js';

export const LITERS_PER_GALLON = 3.785412;

export const gallons = (liters: number): string => `${Math.round(liters / LITERS_PER_GALLON)} gal`;

export const fahrenheit = (celsius: number): number => (celsius * 9) / 5 + 32;
export const celsius = (degrees: number): number => ((degrees - 32) * 5) / 9;

const DAYS_PER_MONTH = 30.4;
const counted = (n: number, unit: string): string => `${n} ${unit}${n === 1 ? '' : 's'}`;

export function age(ticks: number): string {
  const days = Math.floor(ticks / 24);
  if (days < 1) return 'new';
  if (days < 14) return counted(days, 'day');
  if (days < 60) return counted(Math.floor(days / 7), 'week');
  const months = Math.round(days / DAYS_PER_MONTH);
  return months < 24 ? counted(months, 'month') : counted(Math.floor(months / 12), 'year');
}

export const hourName = (hour: number): string => `${hour % 12 || 12} ${hour % 24 < 12 ? 'am' : 'pm'}`;

export const clockTime = (state: SimulationState): string => hourName(getHourOfDay(state)).replace(' ', ':00 ');

export function ago(hours: number): string {
  if (hours < 1) return 'just now';
  return hours < 48 ? `${hours} h ago` : `${Math.floor(hours / 24)} days ago`;
}

/** A stretch of hours in a sentence: by the hour for two days, and by the day after. */
export const lasting = (hours: number): string => (hours < 48 ? counted(Math.max(1, hours), 'hour') : counted(Math.floor(hours / 24), 'day'));

export const day = (state: SimulationState): number => dayOf(state.tick);
