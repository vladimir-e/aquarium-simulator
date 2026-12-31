import { useCallback, useEffect } from 'react';
import { useLab } from '../tank/context.js';
import { handled } from '../tank/tank.js';
import { useRuns } from '../tank/useRuns.js';
import type { LabTank } from '../terms.js';
import type { Place } from './places.js';
import { remediesFor, type Remedy, type Tried } from './remedies.js';

/** Milliseconds a page holds still before what could be done on it is tried: the way there costs nothing. */
const SETTLES = 700;

const keyOf = ({ reach }: Remedy): string => JSON.stringify(reach);

/** Tries what could be done about the places in sight two days ahead, the first of them first, each act once for a tank as it stands. */
export function useTried(tank: LabTank, places: readonly Place[], isTrying: boolean): (remedy: Remedy) => Tried {
  const foresee = useLab((lab) => lab.foresee);
  const { runs, ask } = useRuns(tank);
  const wanted = places.join();

  useEffect(() => {
    if (!isTrying || wanted === '') return undefined;
    const due = setTimeout(() => {
      const acts = new Map((wanted.split(',') as Place[]).flatMap((place) => remediesFor(tank, place)).map((remedy) => [keyOf(remedy), remedy]));
      foresee([...(acts.size > 0 ? ask('left', () => tank) : []), ...[...acts].flatMap(([key, { reach }]) => ask(key, () => handled(tank, reach)))]);
    }, SETTLES);
    return (): void => clearTimeout(due);
  }, [foresee, tank, wanted, isTrying, ask]);

  useEffect(() => (isTrying ? (): void => foresee([]) : undefined), [foresee, isTrying]);

  return useCallback((remedy) => ({ left: runs.left, done: runs[keyOf(remedy)] }), [runs]);
}
