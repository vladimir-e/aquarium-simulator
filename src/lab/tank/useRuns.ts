import { useCallback, useState } from 'react';
import type { Forecast } from '../hands/forecast.js';
import { lifeOf } from '../hands/keeping.js';
import type { LabTank } from '../terms.js';
import { asking, type Asked } from './runner.js';
import { nameOf } from './tank.js';

/** Two days ahead by the name of what is done first; null where they could not be run. */
export type Runs = Record<string, Forecast | null>;
const NONE: Runs = {};

/** The two days ahead run from a tank as it stands, and how to ask for more of them: nothing for one already here. Another tank starts over. */
export function useRuns(tank: LabTank): { runs: Runs; ask: (name: string, ahead: () => LabTank) => Asked[] } {
  const [kept, setKept] = useState<{ of: LabTank; runs: Runs }>({ of: tank, runs: NONE });
  const runs = kept.of === tank ? kept.runs : NONE;
  const ask = useCallback(
    (name: string, ahead: () => LabTank): Asked[] =>
      name in runs
        ? []
        : [
            asking(
              `${nameOf(tank)} ${name}`,
              async (runner) => runner.forecast(lifeOf(ahead())),
              (run): void => setKept((before) => ({ of: tank, runs: { ...(before.of === tank ? before.runs : NONE), [name]: run } }))
            ),
          ],
    [tank, runs]
  );
  return { runs, ask };
}
