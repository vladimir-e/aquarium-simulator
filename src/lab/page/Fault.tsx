import type { ReactElement } from 'react';
import type { SimulationState } from '../../index.js';
import { gaugeOf, inSentence } from '../bands/gauges.js';
import { gravestFirst, metAt, nextFault, sayFault, saySince } from '../lenses/faults.js';
import { isOver, type SeenFault } from '../run/faults.js';
import type { LabTank } from '../terms.js';
import type { Place } from './places.js';
import './fault.css';

const HEADING = 'The simulation does not add up';

const Heading = (): ReactElement => (
  <div role="alert">
    <h2>{HEADING}</h2>
  </div>
);

interface Led {
  tank: LabTank;
  onGo: (place: Place) => void;
  /** Done with what came while the tank was run ahead. */
  onDismiss: () => void;
}

/** The way to where a fault is read, and how many more places have one. */
function Way({ fault, tank: { faults, state }, onGo, onDismiss }: Led & { fault: SeenFault }): ReactElement {
  const more = new Set(faults.map(metAt)).size - 1;
  const over = faults.filter((each) => isOver(each, state.tick)).length;
  return (
    <div className="way">
      <button onClick={() => onGo(metAt(fault))}>See {inSentence(gaugeOf(metAt(fault)))}</button>
      {over > 0 && (
        <button className="dismiss" onClick={onDismiss}>
          {over > 1 ? 'Dismiss all' : 'Dismiss'}
        </button>
      )}
      {more > 0 && <span className="label">and {more} more</span>}
    </div>
  );
}

/** What a tank stands with, over what is found in the tank itself. */
export function FaultPanel(led: Led): ReactElement | null {
  const { faults, state } = led.tank;
  const [fault] = gravestFirst(faults);
  if (!fault) return null;
  return (
    <section className="fault" data-as="panel" aria-label="Fault in the simulation">
      <Heading />
      <p>
        <b>{sayFault(fault, state)}</b>
      </p>
      <p>{saySince(fault, state)} It is the simulation that fails here, not the tank.</p>
      <Way fault={fault} {...led} />
    </section>
  );
}

/** The same in a line over the page, for as long as a reader is `at` any of it: it leads on from one fault to the next. */
export function FaultLine({ at, ...led }: Led & { at: Place | null }): ReactElement | null {
  const { faults, state } = led.tank;
  const fault = nextFault(faults, at);
  if (!fault) return null;
  return (
    <section className="fault" data-as="line" aria-label="Fault in the simulation">
      <div>
        <Heading />
        <p>{sayFault(fault, state)}</p>
      </div>
      <Way fault={fault} {...led} />
    </section>
  );
}

/** What could not be booked of a reading's own stocks, told where it is read. */
export function FaultsAt({ reading, tank: { faults, state } }: { reading: Place; tank: LabTank }): ReactElement | null {
  const here = gravestFirst(faults.filter((fault) => metAt(fault) === reading));
  if (here.length === 0) return null;
  return (
    <div className="fault" data-as="note">
      {here.map((fault) => (
        <p key={`${fault.stock} ${fault.bound} ${fault.told.cause} ${fault.told.part}`}>
          <b>{sayFault(fault, state)}</b> {saySince(fault, state)}
        </p>
      ))}
    </div>
  );
}

/** What an act asks for that the simulation cannot do, before it is done. */
export const FaultAhead = ({ fault, state }: { fault: SeenFault; state: SimulationState }): ReactElement => (
  <div className="fault" data-as="ahead" role="alert">
    <h3>The simulation cannot do all of this</h3>
    <p>{sayFault(fault, state, 'ahead')}</p>
  </div>
);
