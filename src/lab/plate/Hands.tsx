import { ArrowRight } from 'lucide-react';
import { memo, useMemo, type ReactElement } from 'react';
import type { PresetId } from '../../presets/index.js';
import { CHIP, DEVICES, DEVICE_IDS, lacksPower, isRunning } from '../hands/devices.js';
import { DAILY_VERBS, HANDS, MORE_VERBS } from '../hands/index.js';
import { fittedTo } from '../hands/fitted.js';
import { lastDone } from '../hands/record.js';
import { placeOfLead, type Place } from '../page/places.js';
import { useLab } from '../tank/context.js';
import { ago, uncapital } from '../figures.js';
import type { DeviceId, HandId, LabTank } from '../terms.js';
import { Icon } from './Icon.js';
import { useLead } from './useLead.js';

/** Chips the panel has room for. The last counts the devices not shown, and those the tank could have. */
const MOST_CHIPS = 8;

const AUTOMATIC: Partial<Record<HandId, DeviceId>> = { feed: 'autoFeeder', topOff: 'ato', dose: 'autoDoser' };

/** When a verb was last done, or why it has nothing to do; nothing where nobody is known to have done it. */
export function standing(tank: LabTank, hand: HandId): { can: boolean; says: string } {
  const start = HANDS[hand].start(tank.state, tank.keeper);
  if (typeof start === 'string') return { can: false, says: start };
  const last = lastDone(tank, hand);
  if (last !== null) return { can: true, says: ago(tank.state.tick - last) };
  const device = AUTOMATIC[hand];
  return { can: true, says: device && isRunning(tank.state, device) ? `by the ${uncapital(DEVICES[device].name)}` : '' };
}

/** The devices in the order the panel shows them: what the tank has, then what it could have. */
export function rack(id: PresetId, tank: LabTank): { device: DeviceId; reads: string; is: 'running' | 'off' | 'absent' }[] {
  const fitted = fittedTo(id, tank);
  return [...DEVICE_IDS]
    .sort((a, b) => Number(fitted.includes(b)) - Number(fitted.includes(a)))
    .map((device) => {
      const running = isRunning(tank.state, device);
      const absent = device === 'lid' ? 'Open' : 'None';
      return running
        ? { device, reads: CHIP[device](tank.state.equipment), is: 'running' }
        : fitted.includes(device)
          ? { device, reads: device === 'lid' ? 'Open' : lacksPower(tank.state, device) ? 'Out' : 'Off', is: 'off' }
          : { device, reads: absent, is: 'absent' };
    });
}

/** `isLive` is false while the page is over it, and nothing is worth trying ahead for it. */
export const Hands = memo(function Hands({ id, tank, ready, isLive, onGo }: { id: PresetId; tank: LabTank; ready: boolean; isLive: boolean; onGo: (place: Place) => void }): ReactElement {
  const { reach, reachFor, show } = useLab((lab) => lab);
  const lead = useLead(tank, isLive);
  const { reach: advised, gauge, title, result, cost } = lead;
  const verbs = useMemo(() => DAILY_VERBS.map((verb) => ({ verb, ...standing(tank, verb) })), [tank]);
  const devices = useMemo(() => rack(id, tank), [id, tank]);
  const fitted = devices.filter(({ is }) => is !== 'absent');
  const shown = fitted.slice(0, MOST_CHIPS - 1);
  const more = MORE_VERBS.reduce((sum, { verbs: { length } }) => sum + length, 0);

  return (
    <section className="panel hands" aria-label="Your hands">
      <h2>Your hands</h2>
      {advised || gauge ? (
        <button className="lead" disabled={!ready} onClick={() => (advised ? reach(advised, gauge ?? undefined) : onGo(placeOfLead(lead, gauge!, tank)))}>
          {advised ? <Icon of={advised.hand} size={26} /> : <ArrowRight size={26} strokeWidth={1.7} />}
          <span>
            <b>{title}</b>
            <span className="figure">{result}</span>
            {cost && <span className="cost">{cost}</span>}
          </span>
        </button>
      ) : (
        <p className="lead" data-calm>
          <span>
            <b>{title}</b>
            <span>{result}</span>
          </span>
        </p>
      )}
      <div className="verbs">
        {verbs.map(({ verb, can, says }) => (
          <button key={verb} disabled={!ready || !can} onClick={() => reachFor(id, verb)}>
            <Icon of={verb} />
            <b>{HANDS[verb].name}</b>
            <span className="label">{says}</span>
          </button>
        ))}
        <button disabled={!ready} onClick={() => show({ shows: 'verbs' })}>
          <Icon of="more" />
          <b>{more} more</b>
          <span className="label" />
        </button>
      </div>
      <div className="device-chips">
        {shown.map(({ device, reads, is }) => (
          <button key={device} data-is={is} disabled={!ready} aria-label={`${DEVICES[device].name}: ${reads}`} onClick={() => reachFor(id, device)}>
            <Icon of={device} size={19} />
            <span className="figure">{reads}</span>
          </button>
        ))}
        {shown.length < devices.length && (
          <button className="rest" disabled={!ready} aria-label="All devices" onClick={() => show({ shows: 'devices' })}>
            {shown.length === 0 ? 'Fit a device' : `+${devices.length - shown.length}`}
          </button>
        )}
      </div>
    </section>
  );
});
