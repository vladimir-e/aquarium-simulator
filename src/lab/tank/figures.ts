import { getHourOfDay, type SimulationState } from '../../index.js';
import { dayOf } from '../../keeper/index.js';

const LITERS_PER_GALLON = 3.785412;

export const gallons = (liters: number): string => `${Math.round(liters / LITERS_PER_GALLON)} gal`;

const DAYS_PER_MONTH = 30.4;
const counted = (n: number, unit: string): string => `${n} ${unit}${n === 1 ? '' : 's'}`;

/** How old a tank is, as a keeper would say it. */
export function age(ticks: number): string {
  const days = Math.floor(ticks / 24);
  if (days < 1) return 'new';
  if (days < 14) return counted(days, 'day');
  if (days < 60) return counted(Math.floor(days / 7), 'week');
  const months = Math.round(days / DAYS_PER_MONTH);
  return months < 24 ? counted(months, 'month') : counted(Math.floor(months / 12), 'year');
}

/** The time on the clock, twelve-hour. */
export function clockTime(state: SimulationState): string {
  const hour = getHourOfDay(state);
  return `${hour % 12 || 12}:00 ${hour < 12 ? 'am' : 'pm'}`;
}

export const day = (state: SimulationState): number => dayOf(state.tick);
