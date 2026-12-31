import { X } from 'lucide-react';
import type { ReactElement, ReactNode } from 'react';
import type { PresetId } from '../../presets/index.js';
import { KEEPER_HOUR } from '../../keeper/index.js';
import { choreSays, often, untilDue } from '../hands/chores.js';
import { DEVICES } from '../hands/devices.js';
import { HANDS, MORE_VERBS } from '../hands/index.js';
import { dueIn, idle } from '../hands/keeping.js';
import { useLab } from '../tank/context.js';
import { hourName } from '../figures.js';
import type { LabTank } from '../terms.js';
import { Icon } from './Icon.js';
import { rack, standing } from './Hands.js';

interface BandProps {
  id: PresetId;
  tank: LabTank;
}

function ListBand({ title, line, children }: { title: string; line?: string; children: ReactNode }): ReactElement {
  const show = useLab((lab) => lab.show);
  return (
    <section className="panel list-band" aria-label={title}>
      <header>
        <h2>{title}</h2>
        {line && <p>{line}</p>}
        <button aria-label="Back to the systems" onClick={() => show(null)}>
          <X size={20} strokeWidth={1.8} />
        </button>
      </header>
      {children}
    </section>
  );
}

export function VerbsBand({ id, tank }: BandProps): ReactElement {
  const reachFor = useLab((lab) => lab.reachFor);
  return (
    <ListBand title="More to do">
      <div className="more-verbs">
        {MORE_VERBS.map(({ of, verbs }) => (
          <div key={of} role="group" aria-label={of}>
            <h3 className="label">{of}</h3>
            {verbs.map((verb) => {
              const { can, says } = standing(id, tank, verb);
              return (
                <button key={verb} disabled={!can} onClick={() => reachFor(id, verb)}>
                  <Icon of={verb} />
                  <span>
                    <b>{HANDS[verb].name}</b>
                    <span className="label">{says}</span>
                  </span>
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </ListBand>
  );
}

export function DevicesBand({ id, tank }: BandProps): ReactElement {
  const reachFor = useLab((lab) => lab.reachFor);
  return (
    <ListBand title="Devices">
      <div className="all-devices">
        {rack(id, tank).map(({ device, is }) => (
          <button key={device} data-is={is} onClick={() => reachFor(id, device)}>
            <Icon of={device} size={24} />
            <span>
              <b>{DEVICES[device].name}</b>
              <span className="label">{is === 'running' ? DEVICES[device].stands?.(tank.state) : is === 'off' ? 'off' : 'not fitted'}</span>
            </span>
          </button>
        ))}
      </div>
    </ListBand>
  );
}

export function KeeperBand({ id, tank }: BandProps): ReactElement {
  const takeOver = useLab((lab) => lab.takeOver);
  const { keeper, taken, state } = tank;
  const hour = keeper.hour ?? KEEPER_HOUR;
  return (
    <ListBand
      title="The keeper"
      line={
        keeper.schedule.length > 0
          ? `Comes at ${hourName(hour)}. A chore you take over is yours: nobody does it until you do.`
          : 'Nobody keeps this tank. Whatever is done to it, you do.'
      }
    >
      <ul className="chores">
        {keeper.schedule.map((entry, i) => {
          const { action } = entry;
          const mine = taken.includes(action.type);
          return (
            <li key={i}>
              <button role="switch" aria-checked={!mine} onClick={() => takeOver(id, action.type, !mine)}>
                <i />
                <span>
                  <b>{choreSays(action, state)}</b>
                  <span className="label">{mine ? 'yours to do' : (idle(action, state) ?? `${often(entry)}, next ${untilDue(dueIn(entry, state.tick, hour))}`)}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </ListBand>
  );
}
