import type { ReactElement, ReactNode } from 'react';
import type { Harm } from '../../index.js';
import { sayPoints } from '../lenses/tolls.js';
import type { Entry } from './balance.js';
import type { Place } from './places.js';

/** Pixels across for the most any of them moved it. */
const WIDEST = 58;

/** What helped a condition against what hurt it over a day, each leading to the reading behind it where it has one. */
export function Moved({ heading, entries, leadsTo, onGo, children }: { heading: string; entries: Entry[]; leadsTo?: (harm: Harm) => Place | null; onGo?: (place: Place) => void; children?: ReactNode }): ReactElement {
  const most = Math.max(1, ...entries.map(({ amount }) => Math.abs(amount)));
  return (
    <div className="moved">
      <h3>{heading}</h3>
      {entries.map(({ name, amount, harm }) => {
        const to = harm === undefined ? null : (leadsTo?.(harm) ?? null);
        const inside = (
          <>
            <span>{name}</span>
            <i style={{ width: Math.max(3, (Math.abs(amount) / most) * WIDEST) }} />
            <b className="figure">
              {amount > 0 ? '+' : '−'}
              {sayPoints(Math.abs(amount))}
            </b>
          </>
        );
        const about = { 'data-side': amount > 0 ? 'helps' : 'hurts', 'data-harm': harm };
        return to && onGo ? (
          <button key={name} {...about} onClick={() => onGo(to)}>
            {inside}
          </button>
        ) : (
          <div key={name} {...about}>
            {inside}
          </div>
        );
      })}
      {children}
    </div>
  );
}
