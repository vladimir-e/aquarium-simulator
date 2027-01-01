import { getHourOfDay, isColonySpecies } from '../../index.js';
import type { ReadingId } from '../../readings/index.js';
import { edgesOf, severityOf } from '../bands/bands.js';
import { BACTERIA, GAUGES, gaugeOf, say, sayWithUnit } from '../bands/gauges.js';
import { drawingOf, type Species } from '../draw/catalogue.js';
import { capital, uncapital } from '../figures.js';
import type { Act } from '../hands/index.js';
import { hourSays, meetsAfter, outcome } from '../hands/verdict.js';
import { comesBack, helpWith, hoursOf, leadAmong, moveOf, offersOf, type Concern, type Row, type Table, type Target } from '../lenses/advice.js';
import { memberOf, tollOn } from '../lenses/condition.js';
import { conditionGauge, speciesHeld, worstOff } from '../lenses/species.js';
import type { Tried } from '../tank/useTable.js';
import type { LabTank, Reach } from '../terms.js';
import { isConditionOf } from './balance.js';
import { isSpecies, type Place } from './places.js';
import { WORDS } from './words.js';

/** Acts a section has room for. */
const ROOM = 3;

export interface Answer {
  reach: Reach;
  title: string;
  result: string;
  /** What it costs those here, or the water. */
  cost?: string;
}

/** What there is to do about a place. */
export interface Advice {
  heading: string;
  says: string | null;
  answers: Answer[];
}

const answer = ({ reach, title, harm, cost }: Row, result: string): Answer => ({ reach, title, result, ...((harm ?? cost) && { cost: [harm, cost].flatMap((each) => each?.says ?? []).join(' ') }) });

/** As many as there is room for, the best first, and what the plate would lead with always among them. */
function shortlist<T>(all: readonly T[], isLead: (each: T) => boolean): T[] {
  const lead = all.findIndex(isLead);
  return lead < ROOM ? all.slice(0, ROOM) : [...all.slice(0, ROOM - 1), all[lead]!];
}

/** What would be done but for whom it harms. */
const tooDear = ({ title, harm }: Row, does: string): string => `What would ${does} costs more than it brings. ${title}: ${uncapital(harm!.says)}`;

/** Whether a way of an act is one asked for. */
export const isAsked = ({ hand, settings }: Reach, act: Act): boolean =>
  typeof act === 'string' ? act === hand : act.hand === hand && Object.entries(act.settings).every(([key, value]) => (settings as Record<string, unknown>)[key] === value);

/** What an act does to a reading: at once, and over the two days after it. */
function resultFor(reading: ReadingId, { state, left }: Table, { after: then, done }: Row): string {
  const gauge = gaugeOf(reading);
  const [before, after] = [GAUGES[gauge].read(state), GAUGES[gauge].read(then)];
  const atOnce = say(gauge, before) === say(gauge, after) ? null : `${say(gauge, before)} to ${sayWithUnit(gauge, after)} at once.`;
  const met = meetsAfter(gauge, left[gauge], done[gauge]);
  if (atOnce && met !== null) return `${atOnce} Back where it would have been by ${hourSays(getHourOfDay(state), met)}.`;
  const moved = left[gauge].map((value, hour) => Math.abs((done[gauge][hour] ?? 0) - (value ?? 0)));
  const isMostAtOnce = moved[0] === Math.max(...moved);
  if (atOnce && isMostAtOnce && moved.at(-1)! < 10 ** -GAUGES[gauge].digits) return atOnce;
  const later = atOnce && isMostAtOnce ? `${sayWithUnit(gauge, done[gauge].at(-1)!)} in two days, ${say(gauge, left[gauge].at(-1))} if you leave it.` : outcome(gauge, left[gauge], done[gauge], getHourOfDay(state));
  return [atOnce, later].filter(Boolean).join(' ');
}

function sayGain(target: Target, { left }: Table, { done }: Row): string {
  const [is, was] = [hoursOf(target, done, left), hoursOf(target, left, done)].map((hours) => say(target.gauge, hours.at(-1)));
  return target.gauge === 'fishFed' ? `Reserve ${is}% in two days, ${was} if you leave it.` : `Condition ${is} in two days, ${was} if you leave it.`;
}

const TO_DO = 'What to do';
const IDLE = 'Nothing you can do makes much difference within two days.';

const concerning = ({ concerns }: Table, { gauge, species }: Target): Concern | undefined => concerns.find((concern) => concern.gauge === gauge && concern.species === species);

/** Points a day a harm has to cost to be one. */
const FELT = 0.05;

function nothingFor(species: Species, tank: LabTank): string {
  const id = memberOf(tank, species);
  const costs = ((id && tollOn(tank, species, id)?.costs) || []).filter(({ points }) => points >= FELT);
  if (costs.length === 0) return 'Nothing. No harm here is costing it anything.';
  return costs.every(({ by }) => by === 'age') ? 'Nothing. Only its age is costing it.' : 'Nothing you can do eases what is costing it.';
}

/** Hunger comes before what it costs: a reserve is filled long before a point is made back. */
function onSpecies(species: Species, tank: LabTank, table: Table): Advice {
  const [hunger, condition]: [Target, Target] = [{ gauge: 'fishFed', species }, { gauge: conditionGauge(tank.state, species), species }];
  const [isHungry, isWeak] = [hunger, condition].map((target) => concerning(table, target) !== undefined);
  const helps = (isHungry ? [hunger, condition] : [condition]).map((target) => ({ target, ...helpWith(target, table) }));
  const all = helps.flatMap(({ target, offers }) => offers.map(({ row }) => answer(row, sayGain(target, table, row))));
  const [lead] = table.concerns.filter((concern) => concern.species === species).flatMap((concern) => leadAmong(concern, helpWith(concern, table).offers, table) ?? []);
  const each = all.filter(({ reach }, i) => all.findIndex((other) => other.reach.hand === reach.hand) === i);
  const answers = shortlist(each, ({ reach }) => reach.hand === lead?.row.reach.hand);
  const refused = helps.find((each) => each.refused)?.refused;
  return { heading: TO_DO, says: answers.length > 0 ? null : refused ? tooDear(refused, 'help') : isHungry || isWeak ? IDLE : nothingFor(species, tank), answers };
}

const naming = (species: Species, advice: Advice): Advice => ({ ...advice, answers: advice.answers.map((each) => ({ ...each, result: `${capital(drawingOf(species).many)}: ${uncapital(each.result)}` })) });

/** What is wrong with a reading, or will be: the hunger of the fish is that of the hungriest. */
const concernAt = (reading: ReadingId, table: Table): Concern | undefined =>
  table.concerns.find(({ gauge, species }) => gauge === gaugeOf(reading) && (species === undefined || !isColonySpecies(species)));

function righting(reading: ReadingId, concern: Concern, table: Table, isIn: boolean): Advice {
  const { gauge, species, side, value } = concern;
  const { offers, refused } = helpWith(concern, table);
  const lead = leadAmong(concern, offers, table);
  const answers = shortlist(offers, (offer) => offer === lead).map(({ row }) => answer(row, species ? sayGain(concern, table, row) : resultFor(reading, table, row)));
  const ahead = isIn && !species ? `It is in its band now. Left alone it ${side === 'low' ? 'drops' : 'climbs'} to ${sayWithUnit(gauge, value)}.` : null;
  const none = refused ? tooDear(refused, 'help') : comesBack(concern, table) ? 'Left alone it is back in its band by the second day.' : IDLE;
  const advice = { heading: TO_DO, says: answers.length > 0 ? ahead : none, answers };
  return species ? naming(species, advice) : advice;
}

function moving(reading: ReadingId, table: Table, isIn: boolean): Advice {
  const gauge = gaugeOf(reading);
  const isWantedLarger = BACTERIA.some((each) => each === gauge);
  const asked = table.rows.filter(({ reach }) => WORDS[reading].acts.some((act) => isAsked(reach, act)));
  const { offers, refused } = offersOf(asked, (row) => (isWantedLarger ? moveOf(gauge, table, row) : Math.abs(moveOf(gauge, table, row))));
  const answers = offers.slice(0, ROOM).map(({ row }) => answer(row, resultFor(reading, table, row)));
  const none = refused ? tooDear(refused, 'move it') : `${isIn ? 'It is in its band, and nothing' : 'Nothing'} worth doing here moves it within two days.`;
  return { heading: 'What would move it', says: answers.length > 0 ? (isIn ? 'It is in its band.' : null) : none, answers };
}

function onReading(reading: ReadingId, { state }: LabTank, table: Table): Advice {
  const gauge = gaugeOf(reading);
  const isIn = severityOf(gauge, GAUGES[gauge].read(state), edgesOf(state)) === 'safe';
  const concern = concernAt(reading, table);
  return concern ? righting(reading, concern, table, isIn) : moving(reading, table, isIn);
}

/** The worst off of some species, now or soon: the first of them that anything helps. */
function worstOf(isOne: (species: Species) => boolean, tank: LabTank, table: Table): Species | null {
  const wrong = table.concerns.filter(({ species }) => species && isOne(species));
  const helped = wrong.find((concern) => helpWith(concern, table).offers.length > 0);
  return (helped ?? wrong[0])?.species ?? worstOff(tank, isOne);
}

/** What there is to do about a place, read off the one table of everything tried. A condition is told as the species it is of, the worst off where there are several. */
export function adviceOn(place: Place, tank: LabTank, isRunning: boolean, tried: Tried): Advice {
  const waits = isRunning ? 'Pause to see what helps.' : tried === null ? 'Trying every act two days ahead…' : tried === 'lost' ? 'The two days ahead did not run.' : null;
  if (waits || tried === null || tried === 'lost') return { heading: TO_DO, says: waits, answers: [] };
  if (isSpecies(place)) return onSpecies(place, tank, tried);
  const isOne = isConditionOf(place);
  const species = isOne ? worstOf(isOne, tank, tried) : null;
  if (!isOne || !species) return onReading(place, tank, tried);
  const advice = onSpecies(species, tank, tried);
  return speciesHeld(tank).filter((held) => isOne(held.species)).length > 1 ? naming(species, advice) : advice;
}
