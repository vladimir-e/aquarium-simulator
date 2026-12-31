import type { ReactElement } from 'react';
import type { Tried } from '../tank/useTable.js';
import type { LabTank, Reach } from '../terms.js';
import type { Place } from './places.js';
import { adviceOn } from './remedies.js';

/** What there is to do about a place, each act with what the engine says comes of it. */
export function Advised({ place, tank, isNear, isRunning, tried, act }: { place: Place; tank: LabTank; isNear: boolean; isRunning: boolean; tried: Tried; act: (reach: Reach, place: Place) => void }): ReactElement | null {
  if (!isNear) return <div className="remedies" />;
  const { heading, says, answers } = adviceOn(place, tank, isRunning, tried);
  return (
    <div className="remedies">
      <h3>{heading}</h3>
      {says && <p className="label">{says}</p>}
      {answers.map(({ reach, title, result, cost }) => (
        <button key={title} onClick={() => act(reach, place)}>
          <b>{title}</b>
          <span>{result}</span>
          {cost && <span className="cost">{cost}</span>}
        </button>
      ))}
    </div>
  );
}
