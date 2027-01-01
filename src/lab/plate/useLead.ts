import { useMemo } from 'react';
import { UNKNOWN, WAITING, calmLead, leadAtOnce, leadOf, type Lead } from '../lenses/lead.js';
import { useLab } from '../tank/context.js';
import { useConcerns, useTable } from '../tank/useTable.js';
import type { LabTank } from '../terms.js';

/** What to do first. The tank is run two days ahead before it is said, once the clock stands still, and every act on it where those show anything wrong. */
export function useLead(tank: LabTank, isLive: boolean): Lead {
  const isRunning = useLab(({ running }) => running?.kind === 'play' || running?.kind === 'forward');
  const concerns = useConcerns(tank);
  const atOnce = useMemo(() => leadAtOnce(tank), [tank]);
  const table = useTable(tank, !isLive || isRunning || atOnce ? null : concerns && concerns.length > 0 ? 'all' : 'left');

  return useMemo(() => {
    if (atOnce) return atOnce;
    if (table === 'lost') return UNKNOWN;
    if (concerns?.length === 0) return calmLead(tank);
    return table ? leadOf(tank, table) : WAITING[isRunning ? 'running' : 'seeking'];
  }, [atOnce, table, concerns, tank, isRunning]);
}
