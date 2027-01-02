/** What has died in a tank since its first day, counted and told as it dies. */

import type { SimulationState } from '../state.js';
import type { Toxin } from '../livestock/toxins.js';
import { createLog, measured, type LogEntry, type LogText } from './logging.js';

/** What dies as one: a fish, a colony whole, a plant unit, and a bloom there was any of to see. */
export const MORTALS = ['fish', 'colonies', 'plants', 'blooms'] as const;
export type Mortal = (typeof MORTALS)[number];

export interface Deaths {
  count: number;
  /** The tick of the latest; null while there has been none. */
  last: number | null;
}

/** What the water does an animal harm by. */
export type WaterHarm = 'ph' | 'gh' | 'shell' | 'oxygen' | Toxin;

/** What every animal is harmed by. */
export type AnimalHarm = WaterHarm | 'temperature' | 'starvation' | 'waterLevel' | 'flow';

/** What a fish is harmed by. */
export type FishHarm = AnimalHarm | 'age';

/** What a plant and a bloom are both harmed by. */
export type FloraHarm = 'starvation' | 'ph' | 'nutrients';

/** What a plant is harmed by. */
export type PlantHarm = FloraHarm | 'light' | 'gh' | 'nitrate';

/** What costs an organism condition. */
export type Harm = FishHarm | PlantHarm;

/**
 * What something died of: caught by the fish that hunt it, its age, the harm
 * that did most of its last hour's damage, or, for a colony alone, its poor
 * condition, where the last of it was shed in an hour that did it no harm.
 */
export type DeathCause = 'eaten' | 'condition' | Harm;

/** A death as the log carries it. */
export interface Death {
  event: 'fish-died' | 'colony-died' | 'plant-died' | 'algae-died';
  diedOf: DeathCause;
}

const EVENTS: Record<Mortal, Death['event']> = { fish: 'fish-died', colonies: 'colony-died', plants: 'plant-died', blooms: 'algae-died' };

const TOLD_AS: Record<DeathCause, string> = {
  eaten: 'eaten',
  age: 'old age',
  starvation: 'starved',
  condition: 'poor condition',
  temperature: 'temperature',
  oxygen: 'low oxygen',
  ammonia: 'ammonia',
  nitrite: 'nitrite',
  nitrate: 'nitrate',
  co2: 'CO₂',
  ph: 'pH',
  gh: 'hardness',
  shell: 'worn shell',
  waterLevel: 'low water',
  flow: 'strong flow',
  nutrients: 'nutrient deficiency',
  light: 'too much light',
};

export const noDeaths = (): Record<Mortal, Deaths> =>
  Object.fromEntries(MORTALS.map((mortal) => [mortal, { count: 0, last: null }])) as Record<Mortal, Deaths>;

/** One death counted, and the line for the log that tells it: `line` says who died, and the cause is told after it. */
export function recordDeath(draft: Pick<SimulationState, 'deaths' | 'tick'>, mortal: Mortal, line: string | LogText, diedOf: DeathCause): LogEntry {
  draft.deaths[mortal] = { count: draft.deaths[mortal].count + 1, last: draft.tick };
  return createLog(draft.tick, 'simulation', 'warning', measured`${line} (${TOLD_AS[diedOf]})`, { event: EVENTS[mortal], diedOf });
}
