/**
 * Auto feeder — drops a set ration into the tank once a day, at its hour.
 */

import { getHourOfDay } from '../core/clock.js';
import type { Effect } from '../core/effects.js';
import type { SimulationState } from '../state.js';
import { atRecipe } from '../core/organics.js';
import { isPowered, type Powered } from './power.js';

export interface AutoFeeder extends Powered {
  /** Grams of food each feeding drops. */
  amount: number;
  /** Hour of the day it feeds at, 0–23. */
  startHour: number;
}

export const DEFAULT_AUTO_FEEDER: AutoFeeder = {
  enabled: false,
  amount: 0.1,
  startHour: 9,
};

export const MIN_FEED_G = 0.05;
export const MAX_FEED_G = 2.0;

export function autoFeederUpdate(state: SimulationState): Effect[] {
  const { autoFeeder } = state.equipment;
  if (!isPowered(autoFeeder) || getHourOfDay(state) !== autoFeeder.startHour) return [];
  return [{ resource: 'food', delta: atRecipe(autoFeeder.amount), cause: 'auto-feeder' }];
}
