import { useCallback, useEffect, useState } from 'react';
import type { ReadingId } from '../../readings/index.js';
import type { Forecast } from '../hands/forecast.js';
import { lifeOf } from '../hands/keeping.js';
import { useLab } from '../tank/context.js';
import { asking, type Asked } from '../tank/runner.js';
import { handled, nameOf } from '../tank/tank.js';
import type { LabTank } from '../terms.js';
import { remediesFor, type Remedy, type Tried } from './remedies.js';

type Runs = Record<string, Forecast | null>;
const NONE: Runs = {};

/** Milliseconds a page holds still before what could be done on it is tried: the way there costs nothing. */
const SETTLES = 700;

const keyOf = ({ reach }: Remedy): string => JSON.stringify(reach);

/** Tries what could be done about the readings in sight two days ahead, the first of them first, each act once for a tank as it stands. */
export function useTried(tank: LabTank, readings: readonly ReadingId[], isTrying: boolean): (remedy: Remedy) => Tried {
  const foresee = useLab((lab) => lab.foresee);
  const [{ of, runs }, setRuns] = useState<{ of: LabTank; runs: Runs }>({ of: tank, runs: NONE });
  const seen = of === tank ? runs : NONE;
  const wanted = readings.join();

  useEffect(() => {
    if (!isTrying || wanted === '') return undefined;
    const ask = (name: string, ahead: () => LabTank): Asked[] =>
      name in seen
        ? []
        : [
            asking(
              `${nameOf(tank)} ${name}`,
              async (runner) => runner.forecast(lifeOf(ahead())),
              (run): void => setRuns((kept) => ({ of: tank, runs: { ...(kept.of === tank ? kept.runs : NONE), [name]: run } }))
            ),
          ];
    const due = setTimeout(() => {
      const acts = new Map((wanted.split(',') as ReadingId[]).flatMap((reading) => remediesFor(reading, tank)).filter(({ stands }) => !stands).map((remedy) => [keyOf(remedy), remedy]));
      foresee([...(acts.size > 0 ? ask('left', () => tank) : []), ...[...acts].flatMap(([key, { reach }]) => ask(key, () => handled(tank, reach)))]);
    }, SETTLES);
    return (): void => clearTimeout(due);
  }, [foresee, tank, wanted, isTrying, seen]);

  useEffect(() => (isTrying ? (): void => foresee([]) : undefined), [foresee, isTrying]);

  return useCallback((remedy) => ({ left: seen.left, done: seen[keyOf(remedy)] }), [seen]);
}
