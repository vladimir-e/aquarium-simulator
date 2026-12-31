import { memo, useLayoutEffect, useRef, type ReactElement } from 'react';
import type { ReadingId } from '../../readings/index.js';
import { OUT_IS, isOut, severityOf } from '../bands/bands.js';
import { GAUGES, gaugeOf, say } from '../bands/gauges.js';
import { capital } from '../figures.js';
import { drawingOf, type Species } from '../draw/catalogue.js';
import { conditionsOf } from '../lenses/condition.js';
import { lensOf, type LensId } from '../lenses/lenses.js';
import { measureOf } from '../lenses/picture.js';
import { speciesHeld } from '../lenses/species.js';
import { recordOf, standingOf } from '../lenses/standing.js';
import { DAY } from '../figures.js';
import { RECORDED_DAYS } from '../run/sampling.js';
import type { LabTank } from '../terms.js';
import { headOf, isSpecies, parentOf, stretchesOf, type Place } from './places.js';
import { STRETCHES } from './words.js';

function Mark({ severity }: { severity: 'watch' | 'alert' }): ReactElement {
  return <i className="stain" data-severity={severity} role="img" aria-label={OUT_IS[severity]} />;
}

const filled = (share: number): number => Math.max(0.02, Math.min(1, share));

/** The most a figure has stood at in its thirty days. */
function mostOf(reading: ReadingId, { state, history }: LabTank): number {
  const read = recordOf(gaugeOf(reading), history);
  return history.ticks.reduce((most, tick, sample) => (tick >= state.tick - RECORDED_DAYS * DAY ? Math.max(most, read(sample) ?? 0) : most), GAUGES[gaugeOf(reading)].read(state) ?? 0);
}

/** How full a reading's strip is: against its band, with a tick where it ends, or for one with none against the most it has stood at in its thirty days, in ink. */
function Level({ reading, value, tank }: { reading: ReadingId; value: number; tank: LabTank }): ReactElement {
  const gauge = gaugeOf(reading);
  const { edges } = standingOf(tank);
  const measure = severityOf(gauge, value, edges) && measureOf(gauge, edges);
  if (!measure) {
    const most = mostOf(reading, tank);
    return (
      <span className="level" data-unbanded>
        <i style={{ width: `${most > 0 ? filled(value / most) * 100 : 0}%` }} />
      </span>
    );
  }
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

function Reading({ reading, name, tank }: { reading: ReadingId; name: string; tank: LabTank }): ReactElement {
  const gauge = gaugeOf(reading);
  const { reads, edges } = standingOf(tank);
  const value = GAUGES[gauge].read(tank.state) === null ? null : reads[gauge];
  const severity = severityOf(gauge, value, edges);
  const { unit } = GAUGES[gauge];
  return (
    <>
      <span className="name">{name}</span>
      {value !== null && <Level reading={reading} value={value} tank={tank} />}
      <b className="figure">
        {isOut(severity) && <Mark severity={severity} />}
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
        {held && isOut(held.severity) && <Mark severity={held.severity} />}
        {held?.count ?? 0}
      </b>
    </>
  );
}

interface Row {
  place: Place;
  under: Place[];
}

/** A lens's places as its rows: what is a share of another folded under it, and what this tank has none of apart. */
function rowsOf(places: readonly Place[], tank: LabTank): { rows: Row[]; absent: Place[] } {
  const isAbsent = (place: Place): boolean => !isSpecies(place) && GAUGES[gaugeOf(place)].read(tank.state) === null;
  const here = places.filter((place) => !isAbsent(place));
  const own = here.filter((place) => !here.includes(parentOf(place)?.of ?? place) || parentOf(place) === null);
  return { rows: own.map((place) => ({ place, under: here.filter((other) => parentOf(other)?.of === place) })), absent: places.filter(isAbsent) };
}

/** Every reading by lens, the lens being read open and the section in sight marked. A row that others are folded under opens while it, or one of them, is what is read. */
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

  const line = (place: Place, { name, isUnder = false, fold }: { name?: string; isUnder?: boolean; fold?: boolean } = {}): ReactElement => (
    <button key={place} className="row" data-row={place} data-under={isUnder || undefined} aria-expanded={fold} aria-current={place === at || undefined} onClick={() => onGo(place, false)}>
      {isSpecies(place) ? <Kind species={place} tank={tank} /> : <Reading reading={place} name={name ?? GAUGES[gaugeOf(place)].name} tank={tank} />}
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
              rows.flatMap(({ place, under }) => {
                const isOpen = isIn([place, ...under]);
                return [line(place, under.length > 0 ? { fold: isOpen } : {}), ...(isOpen ? under.map((each) => line(each, { name: parentOf(each)!.name, isUnder: true })) : [])];
              })}
            {id === lens && absent.length > 0 && (
              <>
                <button className="row absent" aria-expanded={isIn(absent)} onClick={() => onGo(absent[0]!, false)}>
                  <span className="name">Not in this tank</span>
                  <b className="figure">{absent.length}</b>
                </button>
                {isIn(absent) && absent.map((place) => line(place, { isUnder: true }))}
              </>
            )}
          </section>
        );
      })}
    </nav>
  );
});
