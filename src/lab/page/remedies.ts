import { getHourOfDay, type SimulationState } from '../../index.js';
import type { ReadingId } from '../../readings/index.js';
import { isOut, severityOf, sideOut, type Severity } from '../bands/bands.js';
import { GAUGES, gaugeOf, say, sayWithUnit, type GaugeId } from '../bands/gauges.js';
import { isAnimal, type Species } from '../draw/catalogue.js';
import type { Control } from '../hands/hand.js';
import type { Forecast, Hours } from '../hands/forecast.js';
import { DEVICE_IDS } from '../hands/devices.js';
import { HANDS, reached, titleOf, type Act } from '../hands/index.js';
import { outcome } from '../hands/verdict.js';
import { memberOf, tollOn } from '../lenses/condition.js';
import { JUDGED_AS, isJudged, outOf, type Judged, type Out } from '../lenses/judging.js';
import { limitsOf, nearerSide } from '../lenses/limits.js';
import { allowed, harmOf, isWorthIt, putsRight, waysOf } from '../lenses/mends.js';
import { once } from '../once.js';
import { speciesHeld } from '../lenses/species.js';
import { standingOf } from '../lenses/standing.js';
import type { DeviceId, HandId, LabTank, Reach } from '../terms.js';
import { isConditionOf } from './balance.js';
import { isSpecies, type Place } from './places.js';
import { WORDS } from './words.js';

/** Acts a section has room for. */
const ROOM = 3;

/** One way a hand can be laid on this tank, to be tried two days ahead. */
export interface Remedy {
  reach: Reach;
  title: string;
}

type Tank = Pick<LabTank, 'state' | 'keeper'>;

/** The devices worth switching off for what they bring: without any other the tank only goes without. */
const BRINGS: readonly HandId[] = ['co2Generator', 'autoDoser', 'autoFeeder'];

/** The devices that are only ever started for a figure: another filter comes without its bacteria. */
const KEPT: readonly HandId[] = ['filter'];

const isDevice = (hand: HandId): hand is DeviceId => (DEVICE_IDS as HandId[]).includes(hand);

/** The settings one move of a control away, either way: a slider by a fifteenth of its run at the least. */
function besides(control: Control<object>): object[] {
  if (control.kind === 'pick') {
    const at = control.options.findIndex(({ chosen }) => chosen);
    return [control.options[at - 1], control.options[at + 1]].flatMap((option) => (option ? [option.to] : []));
  }
  const { value, min, max } = control;
  const step = control.kind === 'count' ? 1 : control.step * Math.max(1, Math.round((max - min) / 15 / control.step));
  return [value - step, value + step].filter((to) => to >= min && to <= max).map((to) => control.to(to));
}

/** How a device that runs as it is set may be set otherwise: its first setting moved either way, or off. */
function resets({ hand, settings }: Reach, state: SimulationState): Reach[] {
  if (!isDevice(hand) || KEPT.includes(hand)) return [];
  const first = HANDS[hand].controls(settings, state).find((control) => !(control.kind === 'pick' && control.isTitled));
  return [...(first ? besides(first) : []), ...(BRINGS.includes(hand) ? [{ ...settings, enabled: false }] : [])].map((way) => ({ hand, settings: way }));
}

const isStocked = ({ fish, colonies }: SimulationState): boolean => fish.length + colonies.length > 0;

/** Every way an act may be laid on here that the tank takes. Bottled ammonia is for a tank with no animal in it. */
export function triesOf(act: Act, tank: Tank): Reach[] {
  const { state } = tank;
  const ways = waysOf(tank, act).filter(({ hand }) => hand !== 'doseAmmonia' || !isStocked(state));
  return ways.flatMap((way) => (reached(state, way) === state ? resets(way, state) : [way])).filter((way) => reached(state, way) !== state);
}

/** What eases the harms no figure of the tank's is out of its band for. */
const EASES: Record<string, { animal: readonly Act[]; plant: readonly Act[] }> = {
  starvation: { animal: ['feed'], plant: ['light', 'trimPlants', 'co2Generator'] },
  nutrients: { animal: [], plant: ['dose', 'rootTab', 'autoDoser'] },
  light: { animal: [], plant: ['light'] },
  flow: { animal: ['powerhead', { hand: 'powerhead', settings: { enabled: false } }], plant: [] },
};

/** Harms tried to be eased, the gravest. */
const GRAVEST = 2;
const FELT = 0.05;

/** What its last day cost the one a species is read on, the gravest first. */
function costsOf(species: Species, tank: LabTank): string[] {
  const id = memberOf(tank, species);
  return ((id && tollOn(tank, species, id)?.costs) || []).filter(({ points }) => points >= FELT).map(({ by }) => by);
}

/** What puts right the figure a harm comes from, on the side it harms from. */
function actsAgainst(by: string, species: Species, tank: LabTank): readonly Act[] {
  if (EASES[by]) return EASES[by][isAnimal(species) ? 'animal' : 'plant'];
  const limit = limitsOf(tank, species).find(({ harm }) => harm === by);
  const gauge = limit && gaugeOf(limit.reading);
  return gauge && isJudged(gauge) ? putsRight(gauge, nearerSide(limit)) : [];
}

const actsFor = (species: Species, tank: LabTank): Act[] =>
  costsOf(species, tank)
    .filter((by) => by !== 'age')
    .slice(0, GRAVEST)
    .flatMap((by) => actsAgainst(by, species, tank));

/** The figure a reading is judged by, and the side of its band it is out on: null where it is in it. */
function wrongAt(reading: ReadingId, tank: LabTank): Out | null {
  const { reads, edges } = standingOf(tank);
  const gauge = gaugeOf(reading);
  const judged = isJudged(gauge) ? gauge : (JUDGED_AS as Partial<Record<GaugeId, Judged>>)[gauge];
  return judged && sideOut(gauge, reads[gauge], edges) !== null ? outOf(judged, reads[judged], edges) : null;
}

/** The acts a place may be put right by, or that move a reading nothing is wrong with. */
function actsOn(place: Place, tank: LabTank): readonly Act[] {
  if (isSpecies(place)) return actsFor(place, tank);
  const wrong = wrongAt(place, tank);
  if (!wrong) return WORDS[place].acts;
  const isOne = isConditionOf(place);
  return isOne ? speciesHeld(tank).flatMap(({ species }) => (isOne(species) ? actsFor(species, tank) : [])) : putsRight(wrong.gauge, wrong.side);
}

/** Every act that might move a reading, or ease what harms a species: whether it does is for the engine to say. */
export const remediesFor = once((tank: LabTank, place: Place): Remedy[] => {
  const reaches = new Map(actsOn(place, tank).flatMap((act) => triesOf(act, tank)).map((reach) => [JSON.stringify(reach), reach]));
  return [...reaches.values()].map((reach) => ({ reach, title: titleOf(reach, tank.state) }));
});

/** The two days ahead with an act and without it: null where they could not be run, and nothing at all where they have not been yet. */
export interface Tried {
  left: Forecast | null | undefined;
  done: Forecast | null | undefined;
}

export interface Answer {
  remedy: Remedy;
  result: string;
}

/** What there is to do about a place, once every act has been tried. */
export interface Advice {
  heading: string;
  says: string | null;
  answers: Answer[];
}

const mean = (hours: readonly number[]): number => hours.reduce((sum, value) => sum + value, 0) / (hours.length || 1);
const apart = (left: Hours, done: Hours): number[] => left.map((value, hour) => (done[hour] ?? 0) - (value ?? 0));

/** What an act does to a reading: at once, and over the two days after it. */
function resultFor(reading: ReadingId, reach: Reach, { state }: Pick<LabTank, 'state'>, left: Forecast, done: Forecast): string {
  const gauge = gaugeOf(reading);
  const [before, after] = [GAUGES[gauge].read(state), GAUGES[gauge].read(reached(state, reach))];
  const atOnce = say(gauge, before) === say(gauge, after) ? null : `${say(gauge, before)} to ${sayWithUnit(gauge, after)} at once.`;
  const moved = apart(left[gauge], done[gauge]).map(Math.abs);
  const isMostAtOnce = moved[0] === Math.max(...moved) && moved.at(-1)! >= 10 ** -GAUGES[gauge].digits;
  const later = atOnce && isMostAtOnce ? `In two days ${sayWithUnit(gauge, done[gauge].at(-1)!)}, not ${say(gauge, left[gauge].at(-1))}.` : outcome(gauge, left[gauge], done[gauge], getHourOfDay(state));
  return [atOnce, later].filter(Boolean).join(' ');
}

/** How far an act moves a reading over its two days: toward its band where it is out of it, and either way where it is not. */
function effectOn(reading: ReadingId, wrong: Out | null, left: Forecast, done: Forecast): number {
  const gauge = gaugeOf(reading);
  const moved = apart(left[gauge], done[gauge]);
  if (Math.max(...moved.map(Math.abs)) < 10 ** -GAUGES[gauge].digits) return 0;
  if (!wrong) return Math.abs(mean(moved));
  return isWorthIt(wrong, left[wrong.gauge], done[wrong.gauge]) ? (wrong.side === 'low' ? 1 : -1) * mean(moved) : 0;
}

/** Points of condition an act has to spare in two days to be worth its while. */
const SPARES = 0.3;

function easing(species: Species, left: Forecast, done: Forecast): { effect: number; result: string } {
  const [was, is] = [left, done].map(({ weakest }) => weakest[species]?.at(-1) ?? 0) as [number, number];
  return { effect: is - was >= SPARES ? is - was : 0, result: `In two days ${is.toFixed(1)}, not ${was.toFixed(1)}.` };
}

/** How badly a place stands: null for one in its band, or with none. */
function severityAt(place: Place, tank: LabTank): Severity | null {
  if (!isSpecies(place)) return wrongAt(place, tank)?.severity ?? null;
  const severity = speciesHeld(tank).find(({ species }) => species === place)?.severity ?? null;
  return isOut(severity) ? severity : remediesFor(tank, place).length > 0 ? 'watch' : null;
}

function nothingFor(costs: readonly string[]): string {
  if (costs.length === 0) return 'Nothing. No harm here is costing it anything.';
  return costs.every((by) => by === 'age') ? 'Nothing. Only its age is costing it.' : 'Nothing a hand does here eases what is costing it.';
}

/** What helps, most first, by the engine's own two days ahead: an act that changes nothing in them is left out, and so is one that harms anything else here. */
export function adviceOn(place: Place, tank: LabTank, isRunning: boolean, tried: (remedy: Remedy) => Tried): Advice {
  const severity = severityAt(place, tank);
  const wrong = severity !== null;
  const heading = wrong || isSpecies(place) ? 'What to do' : 'What would move it';
  if (isSpecies(place) && !wrong) return { heading, says: nothingFor(costsOf(place, tank)), answers: [] };
  const remedies = remediesFor(tank, place);
  const isSafe = !isSpecies(place) && severityOf(gaugeOf(place), standingOf(tank).reads[gaugeOf(place)], standingOf(tank).edges) === 'safe';
  const none = {
    heading,
    answers: [],
    says: wrong ? 'Nothing a hand does here helps within two days without doing harm.' : isSafe ? 'Nothing is wrong, and nothing worth doing here moves it within two days.' : 'Nothing worth doing here moves it within two days.',
  };
  if (remedies.length === 0) return none;
  if (isRunning) return { heading, says: `Pause to see what ${wrong ? 'helps' : 'moves it'}.`, answers: [] };
  const runs = remedies.map((remedy) => ({ remedy, ...tried(remedy) }));
  if (runs.some(({ left, done }) => left === undefined || done === undefined)) return { heading, says: `Trying ${remedies.length === 1 ? 'one act' : `${remedies.length} acts`} two days ahead…`, answers: [] };
  const mended = isSpecies(place) ? null : wrongAt(place, tank);
  const moving = runs.flatMap(({ remedy, left, done }) => {
    if (!left || !done) return [];
    const told = isSpecies(place) ? easing(place, left, done) : { effect: effectOn(place, mended, left, done), result: resultFor(place, remedy.reach, tank, left, done) };
    return told.effect > 0 ? [{ remedy, ...told, harm: harmOf(mended, tank.state, reached(tank.state, remedy.reach), { left, done }) }] : [];
  });
  const hands = [...new Set(moving.map(({ remedy }) => remedy.reach.hand))];
  const answers = hands
    .flatMap((hand) => allowed(moving.filter(({ remedy }) => remedy.reach.hand === hand), severity).sort((a, b) => b.effect - a.effect).slice(0, 1))
    .sort((a, b) => b.effect - a.effect)
    .slice(0, ROOM)
    .map(({ remedy, result }): Answer => ({ remedy, result }));
  if (answers.length === 0) return runs.every(({ left, done }) => !left || !done) ? { heading, says: 'The two days ahead did not run.', answers } : none;
  return { heading, says: isSafe ? 'Nothing is wrong with it.' : null, answers };
}
