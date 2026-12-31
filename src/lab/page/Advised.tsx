import type { ReactElement } from 'react';
import type { LabTank } from '../terms.js';
import type { Place } from './places.js';
import { adviceOn, type Remedy, type Tried } from './remedies.js';

/** What there is to do about a place, each act with what the engine says comes of it. */
export function Advised({ place, tank, isNear, isRunning, tried, act }: { place: Place; tank: LabTank; isNear: boolean; isRunning: boolean; tried: (remedy: Remedy) => Tried; act: (remedy: Remedy, place: Place) => void }): ReactElement | null {
  if (!isNear) return <div className="remedies" />;
  const { heading, says, answers } = adviceOn(place, tank, isRunning, tried);
  return (
    <div className="remedies">
      <h3>{heading}</h3>
      {says && <p className="label">{says}</p>}
      {answers.map(({ remedy, result, cost }) => (
        <button key={remedy.title} onClick={() => act(remedy, place)}>
          <b>{remedy.title}</b>
          <span>{result}</span>
          {cost && <span className="cost">{cost}</span>}
        </button>
      ))}
    </div>
  );
}
