import type { ReactElement } from 'react';
import type { PresetId } from '../../presets/index.js';
import { useLab } from '../tank/context.js';
import { FORWARDS } from '../tank/lab.js';
import { LENSES } from './lenses.js';

const PAST_DAYS = 30;
const DAYS_SHOWN = 44;

/** One row a lens on one clock: thirty days behind the line, fourteen ahead of it. */
export function Recorder({ id }: { id: PresetId }): ReactElement {
  const forward = useLab((lab) => lab.forward);
  const ready = useLab((lab) => lab.tanks[id] !== undefined && lab.running?.kind !== 'forward');
  return (
    <section className="panel recorder" aria-label="Systems">
      <h2>Systems</h2>
      <ol className="rows">
        {LENSES.map(({ id: lens, name }) => (
          <li key={lens}>{name}</li>
        ))}
      </ol>
      <div className="clock-face">
        {[30, 20, 10].map((ago) => (
          <span key={ago} className="label ago" style={{ left: `${((PAST_DAYS - ago) / DAYS_SHOWN) * 100}%` }}>
            {ago === PAST_DAYS ? '30 days ago' : ago}
          </span>
        ))}
        <div className="ahead" style={{ left: `${(PAST_DAYS / DAYS_SHOWN) * 100}%` }}>
          <div className="forwards" role="group" aria-label="Carry on under its keeper">
            {FORWARDS.map((days) => (
              <button key={days} disabled={!ready} onClick={() => void forward(id, days)} aria-label={`Forward ${days} ${days === 1 ? 'day' : 'days'}`}>
                +{days}
                {days === 1 && ' day'}
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
