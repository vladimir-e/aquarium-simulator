import type { ReactElement } from 'react';
import { KEEPER_HOUR } from '../../keeper/index.js';
import { nextIn, untilDue } from '../hands/chores.js';
import { atWork } from '../hands/record.js';
import { useLab } from '../tank/context.js';
import { hourName } from '../tank/figures.js';
import type { LabTank } from '../tank/tank.js';

/** Who keeps the tank, under its name, and when they are next at it. */
export function KeeperLine({ tank, ready }: { tank: LabTank; ready: boolean }): ReactElement {
  const show = useLab((lab) => lab.show);
  const isOpen = useLab(({ band }) => band?.shows === 'keeper');
  const { keeper, state } = tank;
  const all = keeper.schedule.length;
  const kept = atWork(tank).schedule;
  const next = nextIn(kept, state.tick, keeper.hour);
  const when = next === null ? '' : `, next ${next < 24 ? `at ${hourName(keeper.hour ?? KEEPER_HOUR)}` : untilDue(next)}`;
  const says = all === 0 ? 'No keeper' : kept.length === 0 ? 'Keeper off, all yours' : `Keeper: ${kept.length === all ? all : `${kept.length} of ${all}`} chores${when}`;
  return (
    <button className="keeper-line" disabled={!ready} aria-expanded={isOpen} onClick={() => show(isOpen ? null : { shows: 'keeper' })}>
      {says}
    </button>
  );
}
