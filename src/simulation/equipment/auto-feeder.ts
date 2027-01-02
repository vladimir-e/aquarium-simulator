/**
 * Auto feeder — drops a set ration into the tank once a day, at its hour.
 */

import { getHourOfDay } from '../base/clock.js';
import type { Effect } from '../tank/effects.js';
import type { SimulationState } from '../tank/state.js';
import { atRecipe } from '../base/organics.js';
import { isPowered } from './power.js';
import type { AutoFeeder } from '../tank/fittings.js';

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
