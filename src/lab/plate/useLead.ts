import { useEffect, useMemo, useState } from 'react';
import { lifeOf } from '../hands/keeping.js';
import { UNKNOWN, WAITING, calmLead, leadAtOnce, toMend, type Lead } from '../lenses/lead.js';
import { useLab } from '../tank/context.js';
import { asking } from '../tank/runner.js';
import { nameOf } from '../tank/tank.js';
import type { LabTank } from '../terms.js';

/** What to do first. Anything with something to mend is run two days ahead before it is said, once the clock stands still. */
export function useLead(tank: LabTank, isLive: boolean): Lead {
  const foresee = useLab((lab) => lab.foresee);
  const isRunning = useLab(({ running }) => running?.kind === 'play' || running?.kind === 'forward');
  const [sought, setSought] = useState<{ of: LabTank; lead: Lead } | null>(null);
  const mending = useMemo(() => toMend(tank), [tank]);
  const atOnce = useMemo(() => leadAtOnce(tank), [tank]);
  const isSought = sought?.of === tank;

  useEffect(() => {
    if (!isLive || isRunning || isSought || !mending) return undefined;
    foresee([
      asking(
        `${nameOf(tank)} mend`,
        async (runner) => ({ lead: await runner.mend(lifeOf(tank), mending) }),
        (found) => setSought({ of: tank, lead: found ? (found.lead ?? calmLead(tank)) : UNKNOWN })
      ),
    ]);
    return (): void => foresee([]);
  }, [foresee, tank, mending, isLive, isRunning, isSought]);

  if (atOnce) return atOnce;
  if (isSought) return sought.lead;
  return WAITING[isRunning ? 'running' : 'seeking'];
}
