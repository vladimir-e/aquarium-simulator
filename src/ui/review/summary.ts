/**
 * The run summary: what this run recorded, off its history's tallies alone —
 * nothing here re-counts the engine.
 */

import type { Tallies } from '../../keeper/index.js';
import { formatVolume, type UnitSystem } from '../utils/units.js';
import { formatElapsed } from '../utils/clock.js';

export type TallyId = 'deaths' | 'births' | 'alerts' | 'water' | 'food';

/** What the run cost, in the order History lays it out. */
export const TALLY_ORDER: readonly TallyId[] = ['deaths', 'births', 'alerts', 'water', 'food'];

export interface Tally {
  label: string;
  value: string;
}

export function runTallies(tallies: Tallies, units: UnitSystem): Record<TallyId, Tally> {
  return {
    deaths: { label: 'deaths', value: String(tallies.deaths) },
    births: { label: 'births', value: String(tallies.births) },
    alerts: { label: 'alerts', value: String(tallies.alerts) },
    water: { label: 'water changed', value: formatVolume(tallies.waterChangedL, units, 0) },
    food: { label: 'fed by hand', value: `${tallies.foodFedG.toFixed(1)} g` },
  };
}

/**
 * How long this run is — what it recorded rather than the tank's age: a restored
 * save opens a history of its own and has nothing behind it to draw however old
 * it is.
 */
export function runLength(tallies: Tallies): string {
  const { hours: ticks } = tallies;
  if (ticks === 0) return '0 ticks';
  return `${ticks} ${ticks === 1 ? 'tick' : 'ticks'} · ${formatElapsed(ticks)}`;
}
