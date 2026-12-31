import { memo, useLayoutEffect, useRef, type ReactElement } from 'react';
import type { ReadingId } from '../../readings/index.js';
import { OUT_IS, isOut, severityOf } from '../bands/bands.js';
import { GAUGES, gaugeOf, say } from '../bands/gauges.js';
import { capital } from '../figures.js';
import { drawingOf, type Species } from '../draw/catalogue.js';
import { lensOf, type LensId } from '../lenses/lenses.js';
import { measureOf } from '../lenses/picture.js';
import { speciesHeld } from '../lenses/species.js';
import { standingOf } from '../lenses/standing.js';
import type { LabTank } from '../terms.js';
import { headOf, isSpecies, stretchesOf, type Place } from './places.js';
import { STRETCHES } from './words.js';

function Mark({ severity }: { severity: 'watch' | 'alert' }): ReactElement {
  return <i className="stain" data-severity={severity} role="img" aria-label={OUT_IS[severity]} />;
}

function Reading({ reading, tank }: { reading: ReadingId; tank: LabTank }): ReactElement {
  const gauge = gaugeOf(reading);
  const { reads, edges } = standingOf(tank);
  const value = GAUGES[gauge].read(tank.state) === null ? null : reads[gauge];
  const measure = value === null ? null : measureOf(gauge, edges);
  const severity = severityOf(gauge, value, edges);
  const fill = measure && Math.max(0.02, Math.min(1, measure(value!)));
  const { low, high } = edges[gauge] ?? {};
  const { name, unit } = GAUGES[gauge];
  return (
    <>
      <span className="name">{name}</span>
      {fill !== null && measure && (
        <span className="level">
          <i style={{ width: `${fill * 100}%` }} />
          {[low, high].map((edge) => {
            const at = edge && measure(edge.watch);
            return at !== undefined && at > 0.02 && at < 0.98 ? <u key={at} style={{ left: `${at * 100}%` }} /> : null;
          })}
        </span>
      )}
      <b className="figure">
        {isOut(severity) && <Mark severity={severity} />}
        {say(gauge, value)}
        {unit && value !== null && <span className="label"> {unit}</span>}
      </b>
    </>
  );
}

function Kind({ species, tank }: { species: Species; tank: LabTank }): ReactElement {
  const held = speciesHeld(tank).find((one) => one.species === species);
  return (
    <>
      <span className="name">{capital(drawingOf(species).many)}</span>
      <b className="figure">
        {held && isOut(held.severity) && <Mark severity={held.severity} />}
        {held?.count ?? 0}
      </b>
    </>
  );
}

/** Every reading by lens, the lens being read open and the section in sight marked. */
export const Index = memo(function Index({ tank, lens, at, onGo }: { tank: LabTank; lens: LensId; at: Place | null; onGo: (place: Place, atHead: boolean) => void }): ReactElement {
  const list = useRef<HTMLElement>(null);
  const { edges, reads } = standingOf(tank);

  useLayoutEffect(() => {
    const [all, row] = [list.current!, list.current!.querySelector<HTMLElement>('[aria-current]')];
    if (!row) return;
    const [top, foot] = [row.offsetTop - 60, row.offsetTop + row.offsetHeight + 40];
    if (top < all.scrollTop) all.scrollTop = top;
    else if (foot > all.scrollTop + all.clientHeight) all.scrollTop = foot - all.clientHeight;
  }, [at, lens]);

  return (
    <nav className="index" ref={list} aria-label="Index">
      {stretchesOf(tank).map(({ lens: id, places }) => {
        const head = lensOf(id).trace.find(({ gauge }) => reads[gauge] !== null)?.gauge;
        return (
          <section key={id} data-open={id === lens || undefined}>
            <button className="lens-name" aria-expanded={id === lens} aria-label={lensOf(id).name} onClick={() => onGo(headOf(id), true)}>
              <b data-lens-name={id}>{lensOf(id).name}</b>
              <span className="label">{STRETCHES[id].about}</span>
              {head && (
                <span className="figure" data-out={isOut(severityOf(head, reads[head], edges)) || undefined}>
                  {say(head, reads[head])}
                </span>
              )}
            </button>
            {id === lens &&
              places.map((place) => (
                <button key={place} className="row" data-row={place} aria-current={place === at || undefined} onClick={() => onGo(place, false)}>
                  {isSpecies(place) ? <Kind species={place} tank={tank} /> : <Reading reading={place} tank={tank} />}
                </button>
              ))}
          </section>
        );
      })}
    </nav>
  );
});

