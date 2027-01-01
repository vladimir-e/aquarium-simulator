import { useEffect, useSyncExternalStore } from 'react';
import { candidatesFor } from '../hands/candidates.js';
import { LEFT, concernsOf, runName, tableOf, type Concern, type Table } from '../lenses/advice.js';
import type { LabTank } from '../terms.js';
import { useLab } from './context.js';
import { handled } from './tank.js';
import { askFor, runsFor, watchRuns } from './useRuns.js';

/** Every act tried on a tank: null while they are still being run, and `lost` where they could not be. */
export type Tried = Table | 'lost' | null;

const tables = new WeakMap<LabTank, Table>();

/** The one table of a tank as it stands, worked out once whoever asks. */
function tableFor(tank: LabTank): Tried {
  const runs = runsFor(tank);
  if (runs[LEFT] === null) return 'lost';
  const table = tables.get(tank) ?? tableOf(tank, runs);
  if (table) tables.set(tank, table);
  return table;
}

/** Tries acts on a tank two days ahead for as long as it is asked to, the tank left alone first: all of them, or none but that. */
export function useTable(tank: LabTank, tries: 'all' | 'left' | null, settles = 0): Tried {
  const foresee = useLab((lab) => lab.foresee);

  useEffect(() => {
    if (!tries) return undefined;
    const due = setTimeout(() => {
      const acts = tries === 'all' ? candidatesFor(tank) : [];
      foresee([...askFor(tank, LEFT, () => tank), ...acts.flatMap((reach) => askFor(tank, runName(reach), () => handled(tank, reach)))]);
    }, settles);
    return (): void => {
      clearTimeout(due);
      foresee([]);
    };
  }, [foresee, tank, tries, settles]);

  return useSyncExternalStore(watchRuns, () => tableFor(tank));
}

/** What is wrong with a tank or about to be; null until its two days left alone have been run. */
export const useConcerns = (tank: LabTank): Concern[] | null =>
  useSyncExternalStore(watchRuns, () => {
    const left = runsFor(tank)[LEFT];
    return left ? concernsOf(tank, left) : null;
  });
