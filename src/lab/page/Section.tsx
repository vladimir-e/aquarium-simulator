import { memo, type ReactElement } from 'react';
import { DEFAULT_CONFIG } from '../../index.js';
import { READINGS, type ReadingId } from '../../readings/index.js';
import { isOut, severityOf } from '../bands/bands.js';
import { GAUGES, gaugeOf, say, sayEdge, type GaugeId } from '../bands/gauges.js';
import { drawingOf, type Species } from '../draw/catalogue.js';
import { DAY, capital, lasting } from '../figures.js';
import { sayFigure } from '../lenses/amounts.js';
import { recordOf, standingOf } from '../lenses/standing.js';
import { MOVED_DAYS, RECORDED_DAYS } from '../run/sampling.js';
import type { LabTank } from '../terms.js';
import { Advised } from './Advised.js';
import { balanceOf, thisDay, thisHour, type Balance, type Ledgered } from './balance.js';
import { BALANCE_HEIGHT, BalanceFigure, PlainFigure } from './Figure.js';
import { Reaches, reachesOf } from './Limits.js';
import type { Place } from './places.js';
import type { Remedy, Tried } from './remedies.js';
import { Ruler } from './Ruler.js';
import { SETS } from './sets.js';
import { WORDS } from './words.js';

/** How long a balance runs over: ten days, or as many as a younger tank has. */
export function shownFor({ spans }: Pick<Balance, 'spans'>): string {
  const hours = spans.at(-1)!.until - spans[0]!.from;
  return hours > (MOVED_DAYS - 1) * DAY ? 'ten days' : lasting(hours);
}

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
function absent(reading: ReadingId): string {
  if (/^(pest_snail|nerite|cherry_shrimp|amano_shrimp)_/.test(reading)) return `No ${drawingOf(reading.replace(/_(mass|condition)$/, '') as Species).many} live here.`;
  if (reading === 'mulm') return 'There is no bed here for it to settle into.';
  if (['cover', 'shade', 'plant_cond'].includes(reading)) return 'No plants grow here.';
  if (reading.startsWith('fish_')) return 'No fish live here.';
  return 'There is no water to read it in.';
}

function Entries({ heading, entries }: Ledgered): ReactElement {
  const most = Math.max(1e-12, ...entries.map(({ amount }) => Math.abs(amount)));
  return (
    <div className="ledger">
      <h3 className="label">{heading}</h3>
      <dl>
        {entries.map(({ name, amount }) => {
          const says = sayFigure(Math.abs(amount));
          const isNothing = says === '0';
          return (
            <div key={name} data-side={isNothing ? undefined : amount > 0 ? 'feeds' : 'drains'}>
              <dt>{name}</dt>
              <dd>
                <i style={{ width: isNothing ? 0 : Math.max(2, (Math.abs(amount) / most) * 46) }} />
                <b className="figure">{isNothing ? '–' : `${amount > 0 ? '+' : '−'}${says}`}</b>
              </dd>
            </div>
          );
        })}
      </dl>
    </div>
  );
}

function Behind({ says }: { says: string[] }): ReactElement | null {
  if (says.length === 0) return null;
  return (
    <div className="behind">
      <h3 className="label">What sets it</h3>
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
  const hour = thisHour(reading, tank);
  const beside = thisDay(reading, tank);
  const advised = <Advised place={reading} {...{ tank, isNear, isRunning, tried }} act={doing.act} />;
  const reaches = reachesOf(reading, tank).length > 0 && <Reaches reading={reading} tank={tank} onGo={doing.go} />;
  if (balance && hour) {
    return (
      <>
        <div className="drawn" style={{ height: BALANCE_HEIGHT }}>
          {isNear && <BalanceFigure reading={reading} tank={tank} balance={balance} />}
        </div>
        <p className="label closing">
          In the {shownFor(balance)} shown {sayFigure(balance.came)} {balance.inWords} came in and {sayFigure(balance.went)} went out.
        </p>
        <div className="under">
          {reaches || <Entries {...hour} />}
          {advised}
        </div>
      </>
    );
  }
  return (
    <>
      <div className="drawn beside">
        <div>{isNear && <PlainFigure reading={reading} tank={tank} />}</div>
        {beside ? <Entries {...beside} /> : <Behind says={SETS[reading]?.(tank) ?? []} />}
      </div>
      {reaches ? (
        <div className="under">
          {reaches}
          {advised}
        </div>
      ) : (
        <div className="across">{advised}</div>
      )}
    </>
  );
};

/** One reading: what it is, where it stands, its thirty days with what fed and drained it, what it moves and what to do. */
export const Section = memo(
  function Section(props: SectionProps): ReactElement {
    const { reading, tank, isLead, doing } = props;
    const { is, why, moves } = WORDS[reading];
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
        {isHere && (
          <nav className="moves" aria-label="It moves">
            <span className="label">It moves</span>
            {moves.map((to) => (
              <button key={to} onClick={() => doing.go(to)}>
                {GAUGES[gaugeOf(to)].name}
              </button>
            ))}
          </nav>
        )}
      </article>
    );
  },
  (was, is) => was.isNear === is.isNear && was.reading === is.reading && (!is.isNear || (was.tank === is.tank && was.tried === is.tried && was.isRunning === is.isRunning))
);
