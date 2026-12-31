import { memo, type ReactElement } from 'react';
import { isColonySpecies, type PlantSpecies } from '../../index.js';
import { drawingOf, isAnimal, type Species } from '../draw/catalogue.js';
import { DAY, capital } from '../figures.js';
import { conditionsOf, judgeOf, memberOf, tollOn, type Course } from '../lenses/condition.js';
import { HARM_AT, LEAF_PLACES, ORGANS } from '../lenses/harms.js';
import { limitsOf, sayPast } from '../lenses/limits.js';
import { speciesHeld, type Counted } from '../lenses/species.js';
import { HARMS, sayPoints } from '../lenses/tolls.js';
import type { LabTank } from '../terms.js';
import { aboutSpecies } from './about.js';
import { Advised } from './Advised.js';
import { movedPoints, type Entry } from './balance.js';
import { bodyOf, worstHarm, type Held } from './holds.js';
import { Stands } from './Limits.js';
import { Planted, SPECIMEN, Specimen } from './Organism.js';
import type { Place } from './places.js';
import type { SectionProps } from './Section.js';

const SAFELY: Record<Course, string> = { mending: 'Mending', settling: 'Settling', steady: 'Doing well', falling: 'Falling' };

function verdictOn({ severity }: Counted, course: Course | null, isHarmed: boolean): string {
  if (severity === 'alert') return 'In danger';
  if (severity === 'watch') return course === 'falling' ? 'Falling' : 'Low';
  return course === 'steady' && isHarmed ? 'Holding steady' : course ? SAFELY[course] : 'Doing well';
}

/** Which of them its condition is. */
function whose(species: Species, tank: LabTank, count: number): string {
  if (isColonySpecies(species)) return 'the colony, told as one';
  if (count === 1) return 'the only one here';
  const all = conditionsOf(tank.state, species).map((condition) => condition.toFixed(0));
  if (all.every((condition) => condition === all[0])) return `all ${count} alike`;
  return (judgeOf(tank, species)?.isWeakest ?? true) ? `the weakest of ${count}` : `one of ${count}, and falling`;
}

/** Points of condition missing under which one is whole. */
const WHOLE = 0.5;

const WIDEST = 66;

/** Its last day by channel, what helped against what hurt, and what they came to. */
function Moved({ species, tank, onGo }: { species: Species; tank: LabTank; onGo: (place: Place) => void }): ReactElement {
  const id = memberOf(tank, species)!;
  const toll = tollOn(tank, species, id);
  const nameOf = (harm: string): string => {
    const limit = limitsOf(tank, species).find((each) => each.harm === harm && Object.keys(each.harmed).length > 0);
    return limit ? sayPast(limit) : HARMS[harm]!;
  };
  const entries = toll ? movedPoints(toll.gains.map(({ by, points }) => [by, points] as const), toll.costs.map(({ by, points }) => [by, points] as const), nameOf) : [];
  const most = Math.max(1, ...entries.map(({ amount }) => Math.abs(amount)));
  const missing = 100 - (judgeOf(tank, species)?.condition ?? 100);
  const row = ({ name, amount, harm }: Entry): ReactElement => {
    const reading = harm === undefined ? null : (HARM_AT[harm]?.reading ?? null);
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
    const side = amount > 0 ? 'helps' : 'hurts';
    return reading ? (
      <button key={name} data-side={side} data-harm={harm} onClick={() => onGo(reading)}>
        {inside}
      </button>
    ) : (
      <div key={name} data-side={side} data-harm={harm}>
        {inside}
      </div>
    );
  };
  return (
    <div className="moved">
      <h3 className="label">{!toll || toll.hours >= DAY ? 'What moves its condition, a day' : `What moved its condition in ${toll.hours} h`}</h3>
      {entries.map(row)}
      {toll && (
        <p className="net" data-side={toll.net < 0 ? 'hurts' : undefined}>
          {entries.length === 0 ? 'Nothing moved it.' : `${sayPoints(Math.abs(toll.net)) === '0.0' ? 'No change' : `${toll.net > 0 ? 'Up' : 'Down'} ${sayPoints(Math.abs(toll.net))}`} in all.`}
        </p>
      )}
      <p className="label">
        {!toll
          ? 'No hour has passed over it here yet.'
          : missing < WHOLE
            ? 'It is whole. Help mends only what is missing, so there is nothing for it to earn.'
            : `Help mends only what is missing, ${sayPoints(missing)} points now. ${toll.course === 'falling' ? 'While harm outruns that, it falls.' : 'It settles where help meets harm.'}`}
      </p>
    </div>
  );
}

function Holds({ rows }: { rows: Held[] }): ReactElement {
  return (
    <div className="holds">
      <h3 className="label">What it holds</h3>
      <dl>
        {rows.map(({ name, value, mark, level }) => (
          <div key={name} data-mark={mark}>
            <dt>{name}</dt>
            <dd className="figure">{value}</dd>
            {level !== undefined && <i style={{ ['--level' as string]: level }} />}
          </div>
        ))}
      </dl>
    </div>
  );
}

/** What is drawn, and where it is stained and by what. */
function caption(species: Species, tank: LabTank): string {
  const id = memberOf(tank, species);
  const sex = tank.state.fish.find((one) => one.id === id)?.sex;
  const harm = worstHarm(tank, species);
  const { organ, leaf } = HARM_AT[harm ?? ''] ?? {};
  const place = isAnimal(species) ? organ && ORGANS[organ] : leaf && LEAF_PLACES[leaf];
  const drawn = sex ? `A ${sex}, cleared` : 'Cleared';
  return harm && place ? `${drawn}. Stained where ${HARMS[harm]} takes it: ${place}.` : `${drawn} to show what the engine keeps inside.`;
}

export const SpeciesSection = memo(
  function SpeciesSection({ species, tank, isNear, isRunning, tried, doing }: Omit<SectionProps, 'reading' | 'isLead'> & { species: Species }): ReactElement | null {
    const held = speciesHeld(tank).find((one) => one.species === species);
    const body = bodyOf(tank, species);
    if (!held || !body) return null;
    const { many, latin } = drawingOf(species);
    const judge = judgeOf(tank, species);
    const condition = judge?.condition ?? Math.min(...conditionsOf(tank.state, species));
    const label = `One of the ${many}, cleared: ${body.rows.map(({ name, value }) => `${name} ${value}`).join(', ')}`;
    return (
      <article className="species" data-place={species} aria-labelledby={`about-${species}`}>
        <header>
          <div>
            <h2 id={`about-${species}`}>
              {capital(many)} <i>{latin}</i>
            </h2>
            <p>{aboutSpecies(species, tank.state)}</p>
          </div>
          <div className="stand" data-severity={held.severity}>
            <p className="value figure">
              {condition.toFixed(0)}
              <span className="label"> condition</span>
            </p>
            <span className="verdict" data-severity={held.severity}>
              <i />
              {verdictOn(held, judge?.toll.course ?? null, worstHarm(tank, species) !== null)}
            </span>
            <p className="label against">{whose(species, tank, held.count)}</p>
          </div>
        </header>
        <div className="organism">
          <figure>
            <div style={{ height: SPECIMEN.height }}>
              {isNear &&
                (body.kind === 'plant' ? (
                  <Planted species={species as PlantSpecies} state={tank.state} at={tank.state.plants.findIndex(({ id }) => id === memberOf(tank, species))} levels={body.levels} label={label} />
                ) : (
                  isAnimal(species) && <Specimen species={species} levels={body.levels} label={label} />
                ))}
            </div>
            <figcaption className="label">{caption(species, tank)}</figcaption>
          </figure>
          <Moved species={species} tank={tank} onGo={doing.go} />
          <Holds rows={body.rows} />
        </div>
        <div className="under">
          <Stands limits={limitsOf(tank, species)} onGo={doing.go} />
          <Advised place={species} {...{ tank, isNear, isRunning, tried }} act={doing.act} />
        </div>
      </article>
    );
  },
  (was, is) => was.isNear === is.isNear && was.species === is.species && (!is.isNear || (was.tank === is.tank && was.tried === is.tried && was.isRunning === is.isRunning))
);
