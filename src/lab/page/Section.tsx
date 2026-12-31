import { memo, type ReactElement } from 'react';
import { DEFAULT_CONFIG } from '../../index.js';
import { READINGS, type ReadingId } from '../../readings/index.js';
import { isOut, severityOf } from '../bands/bands.js';
import { GAUGES, gaugeOf, say, sayEdge, type GaugeId } from '../bands/gauges.js';
import { drawingOf } from '../draw/catalogue.js';
import { DAY, capital } from '../figures.js';
import { recordOf, standingOf } from '../lenses/standing.js';
import { RECORDED_DAYS } from '../run/sampling.js';
import type { LabTank } from '../terms.js';
import { Advised } from './Advised.js';
import { balanceOf, thisDay } from './balance.js';
import { BalanceFigure, BalanceTold, PlainFigure, figureHeight, sayNone } from './Figure.js';
import { Reaches, reachesOf } from './Limits.js';
import { Moved } from './Moved.js';
import { colonyIn, leadsTo, type Place } from './places.js';
import type { Remedy, Tried } from './remedies.js';
import { Ruler } from './Ruler.js';
import { SETS } from './sets.js';
import { WORDS } from './words.js';

/** What the page can do for a section. */
export interface Doing {
  go: (place: Place) => void;
  act: (remedy: Remedy, place: Place) => void;
}

function rangedOver(gauge: GaugeId, { state, history }: LabTank): readonly [number, number] | null {
  const read = recordOf(gauge, history);
  const values = history.ticks.flatMap((tick, sample) => {
    const value = tick >= state.tick - RECORDED_DAYS * DAY ? read(sample) : null;
    return value === null ? [] : [value];
  });
  return values.length > 1 ? [Math.min(...values), Math.max(...values)] : null;
}

/** What a tank without one of something says in place of its figure. */
export function absent(reading: ReadingId): string {
  const colony = colonyIn(reading);
  if (colony) return `No ${drawingOf(colony).many} live here.`;
  if (reading === 'mulm') return 'There is no bed here for it to settle into.';
  if (['cover', 'shade', 'plant_cond'].includes(reading)) return 'No plants grow here.';
  if (reading.startsWith('fish_')) return 'No fish live here.';
  return 'There is no water to read it in.';
}

function Behind({ says }: { says: string[] }): ReactElement | null {
  if (says.length === 0) return null;
  return (
    <div className="behind">
      <h3>What sets it</h3>
      {says.map((line) => (
        <p key={line}>{capital(line)}</p>
      ))}
    </div>
  );
}

function Standing({ reading, tank }: { reading: ReadingId; tank: LabTank }): ReactElement {
  const gauge = gaugeOf(reading);
  const { reads, edges } = standingOf(tank);
  const value = reads[gauge]!;
  const { unit } = GAUGES[gauge];
  const severity = severityOf(gauge, value, edges);
  const { low, high } = edges[gauge] ?? {};
  const isLow = low !== undefined && value < low.watch;
  const edge = isOut(severity) ? (isLow ? low : high)?.[severity] : undefined;
  return (
    <div className="stand" data-severity={severity ?? undefined}>
      <p className="value figure">
        {say(gauge, value)}
        {unit && <span className="label"> {unit}</span>}
      </p>
      {severity ? (
        <>
          <span className="verdict" data-severity={severity}>
            <i />
            {edge === undefined ? 'In band' : `${severity === 'alert' ? 'Alert' : 'Watch'}, ${isLow ? 'under' : 'over'} ${sayEdge(gauge, edge)}`}
          </span>
          <Ruler gauge={gauge} value={value} edges={edges} ranged={rangedOver(gauge, tank)} />
        </>
      ) : (
        <p className="label against">{WORDS[reading].against ?? 'Nothing that lives here sets a band for it.'}</p>
      )}
    </div>
  );
}

export interface SectionProps {
  reading: ReadingId;
  tank: LabTank;
  /** Near enough to be seen soon: only then are its figures drawn, and drawn again. */
  isNear: boolean;
  /** The one its lens follows. */
  isLead: boolean;
  isRunning: boolean;
  tried: (remedy: Remedy) => Tried;
  doing: Doing;
}

const OnePart = ({ reading, tank, isNear, tried, isRunning, doing }: SectionProps): ReactElement => {
  const balance = balanceOf(reading, tank);
  const day = thisDay(reading, tank);
  const height = figureHeight(reading, tank, balance);
  const sets = SETS[reading]?.(tank) ?? [];
  return (
    <>
      {height === 0 ? (
        <p className="none">{sayNone(tank)}</p>
      ) : balance ? (
        <div className="drawn" style={{ height }}>
          {isNear && <BalanceFigure reading={reading} tank={tank} balance={balance} />}
          {isNear && <BalanceTold reading={reading} balance={balance} />}
        </div>
      ) : (
        <div className="drawn beside">
          <div style={{ height }}>{isNear && <PlainFigure reading={reading} tank={tank} />}</div>
          {day ? day.length > 0 && <Moved heading="What moves its condition, a day" entries={day} /> : <Behind says={sets} />}
        </div>
      )}
      {reachesOf(reading, tank).length > 0 && <Reaches reading={reading} tank={tank} onGo={doing.go} />}
      <Advised place={reading} {...{ tank, isNear, isRunning, tried }} act={doing.act} />
    </>
  );
};

/** What else a reading moves of what is here, each once, leading to where it is met. */
function Links({ reading, tank, onGo }: { reading: ReadingId; tank: LabTank; onGo: (place: Place) => void }): ReactElement | null {
  const links = new Map(
    WORDS[reading].moves.flatMap((to) => {
      const link = leadsTo(to, tank);
      return link ? [[link.place, link.name] as const] : [];
    })
  );
  if (links.size === 0) return null;
  return (
    <nav className="moves" aria-label="It moves">
      <span className="label">It moves</span>
      {[...links].map(([place, name]) => (
        <button key={place} onClick={() => onGo(place)}>
          {name}
        </button>
      ))}
    </nav>
  );
}

/** One reading: what it is, where it stands, its thirty days with what fed and drained it, what it moves and what to do. */
export const Section = memo(
  function Section(props: SectionProps): ReactElement {
    const { reading, tank, isLead, doing } = props;
    const { is, why } = WORDS[reading];
    const isHere = READINGS[reading].read(tank.state, DEFAULT_CONFIG) !== null;
    return (
      <article className="reading" data-place={reading} data-lead={isLead || undefined} data-absent={!isHere || undefined} aria-labelledby={`about-${reading}`}>
        <header>
          <div>
            <h2 id={`about-${reading}`}>{GAUGES[gaugeOf(reading)].name}</h2>
            <p>{isHere ? `${is} ${why}` : is}</p>
          </div>
          {isHere && <Standing reading={reading} tank={tank} />}
        </header>
        {isHere ? <OnePart {...props} /> : <p className="absent">{absent(reading)}</p>}
        {isHere && <Links reading={reading} tank={tank} onGo={doing.go} />}
      </article>
    );
  },
  (was, is) => was.isNear === is.isNear && was.reading === is.reading && (!is.isNear || (was.tank === is.tank && was.tried === is.tried && was.isRunning === is.isRunning))
);
