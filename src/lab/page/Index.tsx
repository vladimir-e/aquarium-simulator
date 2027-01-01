import { memo, useLayoutEffect, useRef, type ReactElement } from 'react';
import type { ReadingId } from '../../readings/index.js';
import { OUT_IS, isOut, severityOf, worst } from '../bands/bands.js';
import { GAUGES, gaugeOf, say } from '../bands/gauges.js';
import { capital } from '../figures.js';
import { drawingOf, type Species } from '../draw/catalogue.js';
import { conditionsOf } from '../lenses/condition.js';
import { lensOf, type LensId } from '../lenses/lenses.js';
import { measureOf } from '../lenses/picture.js';
import { speciesHeld } from '../lenses/species.js';
import { standingOf } from '../lenses/standing.js';
import type { LabTank } from '../terms.js';
import { isSpecies, parentOf, stretchesOf, type Place } from './places.js';
import { STRETCHES } from './words.js';

function Stain({ severity }: { severity: 'watch' | 'alert' }): ReactElement {
  return <i className="stain" data-severity={severity} role="img" aria-label={OUT_IS[severity]} />;
}

const filled = (share: number): number => Math.max(0.02, Math.min(1, share));

/** How full a reading's strip is: against its band, with a tick where that ends. One with no band has none: nothing says how much of it is enough. */
function Level({ reading, value, tank }: { reading: ReadingId; value: number; tank: LabTank }): ReactElement | null {
  const gauge = gaugeOf(reading);
  const { edges } = standingOf(tank);
  const measure = severityOf(gauge, value, edges) && measureOf(gauge, edges);
  if (!measure) return null;
  const { low, high } = edges[gauge] ?? {};
  return (
    <span className="level">
      <i style={{ width: `${filled(measure(value)) * 100}%` }} />
      {[low, high].map((edge) => {
        const at = edge && measure(edge.watch);
        return at !== undefined && at > 0.02 && at < 0.98 ? <u key={at} style={{ left: `${at * 100}%` }} /> : null;
      })}
    </span>
  );
}

/** `under` is what is folded away under it: its row takes the stain of the worst of them. */
function Reading({ reading, name, under, tank }: { reading: ReadingId; name: string; under: readonly ReadingId[]; tank: LabTank }): ReactElement {
  const gauge = gaugeOf(reading);
  const { reads, edges } = standingOf(tank);
  const value = GAUGES[gauge].read(tank.state) === null ? null : reads[gauge];
  const severity = severityOf(gauge, value, edges);
  const hidden = worst(under.map((each) => severityOf(gaugeOf(each), reads[gaugeOf(each)], edges)));
  const stain = worst([severity, hidden]);
  const { unit } = GAUGES[gauge];
  return (
    <>
      <span className="name">{name}</span>
      {value !== null && <Level reading={reading} value={value} tank={tank} />}
      <b className="figure" data-out={isOut(severity) || undefined}>
        {isOut(stain) && <Stain severity={stain} />}
        {say(gauge, value)}
        {unit && value !== null && <span className="label"> {unit}</span>}
      </b>
    </>
  );
}

/** A species by how many there are, its strip how the weakest of them stands. */
function Kind({ species, tank }: { species: Species; tank: LabTank }): ReactElement {
  const held = speciesHeld(tank).find((one) => one.species === species);
  return (
    <>
      <span className="name">{capital(drawingOf(species).many)}</span>
      {held && (
        <span className="level">
          <i style={{ width: `${filled(Math.min(...conditionsOf(tank.state, species)) / 100) * 100}%` }} />
        </span>
      )}
      <b className="figure">
        {held && isOut(held.severity) && <Stain severity={held.severity} />}
        {held?.count ?? 0}
      </b>
    </>
  );
}

interface Row {
  place: Place;
  under: Place[];
}

/** A lens's places as its rows: what is a share of another folded under it, and what this tank has none of apart, as the counts of fish are where there are no fish. */
function rowsOf(places: readonly Place[], tank: LabTank): { rows: Row[]; absent: Place[] } {
  const isNull = (place: Place): boolean => !isSpecies(place) && GAUGES[gaugeOf(place)].read(tank.state) === null;
  const isAbsent = (place: Place): boolean => isNull(place) || (['fish', 'fry', 'animals_died', 'plants', 'plant_size', 'plants_died'].includes(place) && isNull(parentOf(place)!.of) && !standingOf(tank).reads[gaugeOf(place as ReadingId)]);
  const here = places.filter((place) => !isAbsent(place));
  const own = here.filter((place) => !here.includes(parentOf(place)?.of ?? place) || parentOf(place) === null);
  return { rows: own.map((place) => ({ place, under: here.filter((other) => parentOf(other)?.of === place) })), absent: places.filter(isAbsent) };
}

/** The one of some places after where a reader is, or the first of them. */
const nextOf = (places: readonly Place[], at: Place | null): Place => places[(places.indexOf(at!) + 1) % places.length]!;

/** Every reading by lens, the lens being read open and the section in sight marked. A row that others are folded under opens while it, or one of them, is what is read. What this tank has none of is one row, that names the one being read and leads on to the next. */
export const Index = memo(function Index({ tank, lens, at, onGo }: { tank: LabTank; lens: LensId; at: Place | null; onGo: (place: Place, atHead: boolean) => void }): ReactElement {
  const list = useRef<HTMLElement>(null);
  const { edges, reads } = standingOf(tank);

  useLayoutEffect(() => {
    const [all, row] = [list.current!, list.current!.querySelector<HTMLElement>('[aria-current]')];
    if (!row) return;
    const [top, foot] = [row.offsetTop - 60, row.offsetTop + row.offsetHeight + 20];
    if (top < all.scrollTop) all.scrollTop = top;
    else if (foot > all.scrollTop + all.clientHeight) all.scrollTop = foot - all.clientHeight;
  }, [at, lens]);

  const line = (place: Place, { name, isUnder = false, fold, under = [] }: { name?: string; isUnder?: boolean; fold?: boolean; under?: readonly Place[] } = {}): ReactElement => (
    <button key={place} className="row" data-row={place} data-under={isUnder || undefined} aria-expanded={fold} aria-current={place === at || undefined} onClick={() => onGo(place, false)}>
      {isSpecies(place) ? <Kind species={place} tank={tank} /> : <Reading reading={place} name={name ?? GAUGES[gaugeOf(place)].name} under={fold === false ? under.filter((each): each is ReadingId => !isSpecies(each)) : []} tank={tank} />}
    </button>
  );

  return (
    <nav className="index" ref={list} aria-label="Index">
      {stretchesOf(tank).map(({ lens: id, places }) => {
        const head = lensOf(id).trace.find(({ gauge }) => reads[gauge] !== null)?.gauge;
        const { rows, absent } = rowsOf(places, tank);
        const isIn = (all: readonly Place[]): boolean => at !== null && all.includes(at);
        return (
          <section key={id} data-open={id === lens || undefined}>
            <button className="lens-name" aria-expanded={id === lens} aria-label={lensOf(id).name} onClick={() => onGo(places[0]!, true)}>
              <b data-lens-name={id}>{lensOf(id).name}</b>
              <span className="label">{STRETCHES[id].about}</span>
              {head && (
                <span className="figure" data-out={isOut(severityOf(head, reads[head], edges)) || undefined}>
                  {say(head, reads[head])}
                </span>
              )}
            </button>
            {id === lens &&
              rows.flatMap(({ place, under }) => {
                const isOpen = isIn([place, ...under]);
                return [line(place, under.length > 0 ? { fold: isOpen, under } : {}), ...(isOpen ? under.map((each) => line(each, { name: parentOf(each)!.name, isUnder: true })) : [])];
              })}
            {id === lens && absent.length > 0 && (
              <button className="row absent" data-row={isIn(absent) ? at : undefined} aria-current={isIn(absent) || undefined} onClick={() => onGo(nextOf(absent, at), false)}>
                <span className="name">Not in this tank</span>
                <b className={isIn(absent) ? undefined : 'figure'}>{isIn(absent) ? GAUGES[gaugeOf(at as ReadingId)].name : absent.length}</b>
              </button>
            )}
          </section>
        );
      })}
    </nav>
  );
});
