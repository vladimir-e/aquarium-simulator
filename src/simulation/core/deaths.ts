/** What has died in a tank since its first day, counted as it dies. */

import type { SimulationState } from '../state.js';

/** What dies as one: a fish, a colony whole, a plant unit, and a bloom there was any of to see. */
export const MORTALS = ['fish', 'colonies', 'plants', 'blooms'] as const;
export type Mortal = (typeof MORTALS)[number];

export interface Deaths {
  count: number;
  /** The tick of the latest; null while there has been none. */
  last: number | null;
}

export const noDeaths = (): Record<Mortal, Deaths> =>
  Object.fromEntries(MORTALS.map((mortal) => [mortal, { count: 0, last: null }])) as Record<Mortal, Deaths>;

export function countDeath(draft: Pick<SimulationState, 'deaths' | 'tick'>, mortal: Mortal): void {
  draft.deaths[mortal] = { count: draft.deaths[mortal].count + 1, last: draft.tick };
}
