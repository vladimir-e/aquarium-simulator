import { memo, type ReactElement } from 'react';
import { isColonySpecies, type PlantSpecies } from '../../index.js';
import { isOut } from '../bands/bands.js';
import { drawingOf, isAnimal, type Species } from '../draw/catalogue.js';
import { DAY, capital } from '../figures.js';
import { conditionsOf, hungerOf, judgeOf, memberOf, tollOn, type Course } from '../lenses/condition.js';
import { HARM_AT, LEAF_PLACES, ORGANS, readingBehind } from '../lenses/harms.js';
import { limitsOf } from '../lenses/limits.js';
import { speciesHeld, type Counted } from '../lenses/species.js';
import { HARMS, sayPoints } from '../lenses/tolls.js';
import { REPAIR } from '../run/day.js';
import type { LabTank } from '../terms.js';
import { aboutSpecies } from './about.js';
import { Advised } from './Advised.js';
import { movedPoints, nameOfHarm } from './balance.js';
import { STAINS, bodyOf, worstHarm, type Body, type Held } from './holds.js';
import { Stands } from './Limits.js';
import { Moved } from './Moved.js';
import { leadersOn } from './parts.js';
import type { Place } from './places.js';
import { LARGE, PlantSpecimen, SmallPlant } from './Planted.js';
import type { SectionProps } from './Section.js';
import { SmallSpecimen, Specimen, stageOf } from './Specimen.js';

const SAFELY: Record<Course, string> = { mending: 'Mending', settling: 'Settling', steady: 'Doing well', falling: 'Falling' };
const HUNGER = { watch: 'Hungry', alert: 'Starving' } as const;

function verdictOn({ severity, species }: Counted, tank: LabTank): string {
  const course = judgeOf(tank, species)?.toll.course ?? null;
  const hunger = hungerOf(tank, species);
  if (isOut(hunger) && hunger === severity) return HUNGER[hunger];
  if (severity === 'alert') return 'In danger';
  if (severity === 'watch') return course === 'falling' ? 'Falling' : 'Low';
  return course === 'steady' && worstHarm(tank, species) !== null ? 'Holding steady' : course ? SAFELY[course] : 'Doing well';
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

/** Points its surroundings offer past what one could use of them that show in the figures. */
const DIFFERS = 0.1;

const GOES: Record<Course, string> = { falling: 'and falling', settling: 'and settling lower', steady: 'and holding there', mending: 'and climbing' };

/** Its last day by channel, what helped against what hurt, and what they came to. */
function Day({ species, tank, onGo }: { species: Species; tank: LabTank; onGo: (place: Place) => void }): ReactElement {
  const toll = tollOn(tank, species, memberOf(tank, species)!);
  if (!toll) return <Moved heading="What moves its condition, a day" entries={[]}><p className="label">No hour has passed over it here yet.</p></Moved>;
  const pairs = (side: 'gains' | 'costs'): (readonly [string, number])[] => toll[side].map(({ by, points }) => [by, points] as const);
  const entries = movedPoints(pairs('gains'), pairs('costs'), (harm) => nameOfHarm(harm, [species], tank));
  const missing = 100 - (judgeOf(tank, species)?.condition ?? 100);
  const net = sayPoints(Math.abs(toll.net));
  const usedUp = toll.gains.reduce((sum, { by, points }) => (by === REPAIR ? sum : sum + points), 0);
  return (
    <Moved heading={toll.hours >= DAY ? 'What moves its condition, a day' : `What moved its condition in ${toll.hours} h`} entries={entries} leadsTo={(harm) => readingBehind(harm, species, tank)} onGo={onGo}>
      {entries.length > 0 && <p className="net">{net === '0.0' ? 'Even, all told.' : `${toll.net > 0 ? 'Up' : 'Down'} ${net} all told.`}</p>}
      <p className="label">{missing < WHOLE ? 'At full condition, with nothing to repair.' : `${missing.toFixed(0)} short of full${toll.course ? `, ${GOES[toll.course]}` : ''}.`}</p>
      {toll.offered - usedUp >= DIFFERS && <p className="label" data-offered>{`Its surroundings offer up to ${sayPoints(toll.offered)}${toll.hours >= DAY ? ' a day' : ''}, ${usedUp < DIFFERS ? 'and it had next to no use for that' : `and by what it was missing it used ${sayPoints(usedUp)}`}.`}</p>}
    </Moved>
  );
}

function Holds({ rows }: { rows: Held[] }): ReactElement {
  return (
    <div className="holds">
      <h3>What it holds</h3>
      <dl>
        {rows.map(({ name, value, isWords, mark, level }) => (
          <div key={name} data-mark={mark}>
            <dt>{name}</dt>
            <dd className={isWords ? 'label' : 'figure'}>{value}</dd>
            {level !== undefined && <i style={{ ['--level' as string]: level }} />}
          </div>
        ))}
      </dl>
    </div>
  );
}

/** What is drawn small, and where it is stained and by what. */
function caption(species: Species, tank: LabTank): string {
  const id = memberOf(tank, species);
  const sex = tank.state.fish.find((one) => one.id === id)?.sex;
  const harm = worstHarm(tank, species);
  const { organ, leaf } = HARM_AT[harm ?? ''] ?? {};
  const place = isAnimal(species) ? organ && ORGANS[organ] : leaf && LEAF_PLACES[leaf];
  const drawn = sex ? `A ${sex}, cleared` : 'Cleared';
  if (harm && place) return `${drawn}. The stain is ${HARMS[harm]}, at ${place}.`;
  const isOld = (id && tollOn(tank, species, id)?.costs.some(({ by, points }) => by === 'age' && points >= STAINS)) || false;
  return isOld ? `${drawn}. Old age, nothing to treat.` : `${drawn} to show what is inside.`;
}

interface Shown {
  species: Species;
  tank: LabTank;
  body: Body;
  label: string;
  onGo: (place: Place) => void;
}

const heightOf = (species: Species): number => (isAnimal(species) ? stageOf(species).height : LARGE.height);

function Large({ species, tank, body, label, onGo }: Shown): ReactElement {
  if (body.kind === 'plant') return <PlantSpecimen species={species as PlantSpecies} {...{ tank, body, label, onGo }} />;
  return isAnimal(species) ? <Specimen species={species} levels={body.levels} leaders={leadersOn(species, tank, body)} {...{ label, onGo }} /> : <></>;
}

function Small({ species, tank, body, label, onGo }: Shown): ReactElement {
  const onOpen = (): void => onGo(species);
  if (body.kind === 'plant') return <SmallPlant species={species as PlantSpecies} {...{ tank, body, label, onOpen }} />;
  return isAnimal(species) ? <SmallSpecimen species={species} levels={body.levels} leaders={leadersOn(species, tank, body)} {...{ label, onOpen }} /> : <></>;
}

/** A species: the one it is read on, cleared, with what helps it and hurts it, what it can stand, what it holds, and what to do. The first of Life and any that is gone into is drawn large. */
export const SpeciesSection = memo(
  function SpeciesSection({ species, tank, isNear, isRunning, isLead, isLarge, tried, doing }: Omit<SectionProps, 'reading'> & { species: Species; isLarge: boolean }): ReactElement | null {
    const held = speciesHeld(tank).find((one) => one.species === species);
    const body = bodyOf(tank, species);
    if (!held || !body) return null;
    const { many, latin } = drawingOf(species);
    const condition = judgeOf(tank, species)?.condition ?? Math.min(...conditionsOf(tank.state, species));
    const label = `One of the ${many}, cleared: ${body.rows.map(({ name, value }) => `${name} ${value}`).join(', ')}`;
    const shown = { species, tank, body, label, onGo: doing.go };
    const day = <Day species={species} tank={tank} onGo={doing.go} />;
    const stands = <Stands limits={limitsOf(tank, species)} isBrief={isLarge} onGo={doing.go} />;
    return (
      <article className="species" data-place={species} data-lead={isLead || undefined} data-large={isLarge || undefined} aria-labelledby={`about-${species}`}>
        <header>
          <div>
            <h2 id={`about-${species}`}>
              {capital(many)} <i>{latin}</i>
            </h2>
            <p>{aboutSpecies(species, tank)}</p>
          </div>
          <div className="stand" data-severity={held.severity}>
            <p className="value figure">
              {condition.toFixed(0)}
              <span className="label"> condition</span>
            </p>
            <span className="verdict" data-severity={held.severity}>
              <i />
              {verdictOn(held, tank)}
            </span>
            <p className="label against">{whose(species, tank, held.count)}</p>
          </div>
        </header>
        {isLarge ? (
          <>
            <div className="laid" style={{ height: heightOf(species) }}>
              {isNear && <Large {...shown} />}
            </div>
            <div className="columns">
              {day}
              {stands}
              <Holds rows={body.rows} />
            </div>
          </>
        ) : (
          <>
            <div className="organism">
              <figure>
                <div className="laid small">{isNear && <Small {...shown} />}</div>
                <figcaption className="label">{caption(species, tank)}</figcaption>
              </figure>
              {day}
              <Holds rows={body.rows} />
            </div>
            {stands}
          </>
        )}
        <Advised place={species} {...{ tank, isNear, isRunning, tried }} act={doing.act} />
      </article>
    );
  },
  (was, is) =>
    was.isNear === is.isNear && was.species === is.species && was.isLarge === is.isLarge && was.isLead === is.isLead && (!is.isNear || (was.tank === is.tank && was.tried === is.tried && was.isRunning === is.isRunning))
);
