import { useSyncExternalStore } from 'react';
import type { Forecast } from '../hands/forecast.js';
import { lifeOf } from '../hands/keeping.js';
import type { LabTank } from '../terms.js';
import { asking, type Asked } from './runner.js';
import { nameOf } from './tank.js';

/** Two days ahead by the name of what is done first; null where they could not be run. */
export type Runs = Record<string, Forecast | null>;
const NONE: Runs = {};

/** Every one run for a tank as it stands, for as long as it does. */
const kept = new WeakMap<LabTank, Runs>();
const watching = new Set<() => void>();
export const watchRuns = (told: () => void): (() => void) => {
  watching.add(told);
  return () => void watching.delete(told);
};

export const runsFor = (tank: LabTank): Runs => kept.get(tank) ?? NONE;

/** What to ask for to have two days run from a tank, by the name of what is done first: nothing where they have been. */
export const askFor = (tank: LabTank, name: string, ahead: () => LabTank): Asked[] =>
  name in runsFor(tank)
    ? []
    : [
        asking(
          `${nameOf(tank)} ${name}`,
          async (runner) => runner.forecast(lifeOf(ahead())),
          (run): void => {
            kept.set(tank, { ...kept.get(tank), [name]: run });
            for (const told of watching) told();
          }
        ),
      ];

export const useRuns = (tank: LabTank): Runs => useSyncExternalStore(watchRuns, () => runsFor(tank));
