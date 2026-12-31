import { memo, type ReactElement } from 'react';
import { DEFAULT_CONFIG } from '../../index.js';
import { READINGS, type ReadingId } from '../../readings/index.js';
import { isOut, severityOf } from '../bands/bands.js';
import { GAUGES, gaugeOf, say, sayEdge, type GaugeId } from '../bands/gauges.js';
import { drawingOf, type Species } from '../draw/catalogue.js';
import { DAY, capital } from '../figures.js';
import { conditionsOf } from '../lenses/condition.js';
import { speciesHeld } from '../lenses/species.js';
import { recordOf, standingOf } from '../lenses/standing.js';
import { RECORDED_DAYS } from '../run/sampling.js';
import type { LabTank } from '../terms.js';
import { balanceOf, sayFigure, thisDay, thisHour, type Ledgered } from './balance.js';
import { BALANCE_HEIGHT, BalanceFigure, PlainFigure } from './Figure.js';
import type { Place } from './places.js';
import { countOfRemedies, remediesFor, resultOf, type Remedy, type Tried } from './remedies.js';
import { Kinds, Ruler } from './Ruler.js';
import { SETS } from './sets.js';
import { WORDS } from './words.js';

/** What the page can do for a section. */
export interface Doing {
  go: (place: Place) => void;
  act: (remedy: Remedy, gauge: GaugeId) => void;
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

function Remedies({ reading, tank, tried, isRunning, act }: { reading: ReadingId; tank: LabTank; tried: (remedy: Remedy) => Tried; isRunning: boolean; act: Doing['act'] }): ReactElement | null {
  const remedies = remediesFor(reading, tank);
  if (remedies.length === 0) return null;
  return (
    <div className="remedies">
      <h3>What to do</h3>
      <div>
        {remedies.map((remedy) => (
          <button key={remedy.hand} onClick={() => act(remedy, gaugeOf(reading))}>
            <b>{remedy.title}</b>
            <span>{resultOf(reading, remedy, tank, tried(remedy), isRunning)}</span>
          </button>
        ))}
      </div>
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

/** Pixels what to do takes: its heading, and each of its buttons with the room over it. */
const HEADING = 18;
const BUTTON = 68;

const OnePart = ({ reading, tank, isNear, tried, isRunning, doing }: SectionProps): ReactElement => {
  const gauge = gaugeOf(reading);
  const value = GAUGES[gauge].read(tank.state)!;
  const balance = balanceOf(reading, tank);
  const hour = thisHour(reading, tank);
  const beside = thisDay(reading, tank);
  const count = countOfRemedies(reading, tank);
  const remedies = isNear && <Remedies {...{ reading, tank, tried, isRunning }} act={doing.act} />;
  if (balance && hour) {
    return (
      <>
        <div className="drawn" style={{ height: BALANCE_HEIGHT }}>
          {isNear && <BalanceFigure reading={reading} tank={tank} balance={balance} />}
        </div>
        <p className="label closing">
          In the days shown {sayFigure(balance.came)} {balance.inWords} came in and {sayFigure(balance.went)} went out.
        </p>
        <div className="under">
          <div>
            <Entries {...hour} />
            {reading === 'temp' && <Kinds gauge="temperature" value={value} state={tank.state} />}
          </div>
          <div style={{ minHeight: count > 0 ? HEADING + count * BUTTON : 0 }}>{remedies}</div>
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
      {reading === 'ph' && <Kinds gauge="ph" value={value} state={tank.state} />}
      {count > 0 && <div className="across" style={{ minHeight: HEADING + BUTTON }}>{remedies}</div>}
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

/** A species' place on the page, by its name and how many there are. */
export const SpeciesHeading = memo(function SpeciesHeading({ species, tank }: { species: Species; tank: LabTank }): ReactElement {
  const { many, latin } = drawingOf(species);
  const held = speciesHeld(tank).find((one) => one.species === species);
  const least = Math.min(...conditionsOf(tank.state, species));
  return (
    <article className="species" data-place={species}>
      <h2>
        {capital(many)} <i>{latin}</i>
      </h2>
      {held && (
        <p className="value figure">
          {held.count}
          <span className="label"> {held.count === 1 ? 'at' : 'the weakest at'} {least.toFixed(0)}% condition</span>
        </p>
      )}
    </article>
  );
});
