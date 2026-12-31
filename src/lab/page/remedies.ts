import { getHourOfDay } from '../../index.js';
import type { ReadingId } from '../../readings/index.js';
import { edgesOf, isOut, sideOut } from '../bands/bands.js';
import { GAUGES, gaugeOf, readAll, say, sayWithUnit } from '../bands/gauges.js';
import { isAnimal, type Species } from '../draw/catalogue.js';
import type { Control } from '../hands/hand.js';
import type { Forecast, Hours } from '../hands/forecast.js';
import { DEVICE_IDS } from '../hands/devices.js';
import { HANDS, reached, titleOf } from '../hands/index.js';
import { outcome, verdict } from '../hands/verdict.js';
import { memberOf, tollOn } from '../lenses/condition.js';
import { HARM_AT } from '../lenses/harms.js';
import { speciesHeld } from '../lenses/species.js';
import { standingOf } from '../lenses/standing.js';
import type { DeviceId, HandId, LabTank, Reach } from '../terms.js';
import { isSpecies, type Place } from './places.js';
import { WORDS } from './words.js';

/** Acts a section has room for. */
const ROOM = 3;

/** One way a hand can be laid on this tank, to be tried two days ahead. */
export interface Remedy {
  hand: HandId;
  reach: Reach;
  title: string;
}

type Tank = Pick<LabTank, 'state' | 'keeper'>;

/** The devices worth switching off for what they bring: without any other the tank only goes without. */
const BRINGS: readonly HandId[] = ['co2Generator', 'autoDoser', 'autoFeeder'];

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

/** How a hand may be laid on here: as it opens, and for a device that runs as it is set, its first setting moved either way. */
function waysOf(hand: HandId, { state, keeper }: Tank): Reach[] {
  const { start, controls } = HANDS[hand];
  const settings = start(state, keeper);
  if (typeof settings === 'string') return [];
  const reach = { hand, settings };
  if (reached(state, reach) !== state) return [reach];
  if (!isDevice(hand)) return [];
  const own = controls(settings, state);
  const first = own.find((control) => !(control.kind === 'pick' && control.isTitled));
  const ways = [...(first ? besides(first) : []), ...(BRINGS.includes(hand) ? [{ ...settings, enabled: false }] : [])];
  return ways.map((way) => ({ hand, settings: way })).filter((way) => reached(state, way) !== state);
}

/** The hands that answer each harm where its reading's own do not. */
const EASES: Record<'starvation' | 'nutrients', { animal: readonly HandId[]; plant: readonly HandId[] }> = {
  starvation: { animal: ['feed'], plant: ['light', 'trimPlants', 'co2Generator'] },
  nutrients: { animal: [], plant: ['dose', 'rootTab', 'autoDoser'] },
};

/** Harms tried to be eased, the gravest. */
const GRAVEST = 2;
const FELT = 0.05;

/** What its last day cost the one a species is read on, the gravest first. */
function costsOf(species: Species, tank: LabTank): string[] {
  const id = memberOf(tank, species);
  return ((id && tollOn(tank, species, id)?.costs) || []).filter(({ points }) => points >= FELT).map(({ by }) => by);
}

function handsFor(species: Species, tank: LabTank): readonly HandId[] {
  const hands = costsOf(species, tank)
    .filter((by) => by !== 'age')
    .slice(0, GRAVEST)
    .flatMap((by) => {
      if (by === 'starvation' || by === 'nutrients') return EASES[by][isAnimal(species) ? 'animal' : 'plant'];
      const reading = HARM_AT[by]?.reading;
      return reading ? WORDS[reading].acts : [];
    });
  return [...new Set(hands)];
}

const found = new WeakMap<LabTank, Map<Place, Remedy[]>>();

/** Every act that might move a reading, or ease what harms a species: whether it does is for the engine to say. */
export function remediesFor(place: Place, tank: LabTank): Remedy[] {
  const kept = found.get(tank) ?? new Map<Place, Remedy[]>();
  found.set(tank, kept);
  const known = kept.get(place);
  if (known) return known;
  const hands = isSpecies(place) ? handsFor(place, tank) : WORDS[place].acts;
  const remedies = hands.flatMap((hand) => waysOf(hand, tank).map((reach): Remedy => ({ hand, reach, title: titleOf(reach, tank.state) })));
  kept.set(place, remedies);
  return remedies;
}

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

/** Whether an act harms something else here more than leaving it alone does. */
function doesHarm({ state }: LabTank, reach: Reach, left: Forecast, done: Forecast): boolean {
  const after = reached(state, reach);
  return verdict({ reads: readAll(state), edges: edgesOf(state) }, { reads: readAll(after), edges: edgesOf(after) }, { left, done })?.harm === true;
}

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
function effectOn(reading: ReadingId, tank: LabTank, left: Forecast, done: Forecast): number {
  const gauge = gaugeOf(reading);
  const { reads, edges } = standingOf(tank);
  const moved = apart(left[gauge], done[gauge]);
  if (Math.max(...moved.map(Math.abs)) < 10 ** -GAUGES[gauge].digits) return 0;
  const side = sideOut(gauge, reads[gauge], edges);
  return side === null ? Math.abs(mean(moved)) : (side === 'low' ? 1 : -1) * mean(moved);
}

/** Points of condition an act has to spare in two days to be worth its while. */
const SPARES = 0.1;

function easing(species: Species, left: Forecast, done: Forecast): { effect: number; result: string } {
  const [was, is] = [left, done].map(({ weakest }) => weakest[species]?.at(-1) ?? 0) as [number, number];
  return { effect: is - was >= SPARES ? is - was : 0, result: `In two days ${is.toFixed(1)}, not ${was.toFixed(1)}.` };
}

const isWrong = (place: Place, tank: LabTank): boolean => {
  if (isSpecies(place)) return remediesFor(place, tank).length > 0 || isOut(speciesHeld(tank).find(({ species }) => species === place)?.severity);
  const { reads, edges } = standingOf(tank);
  return sideOut(gaugeOf(place), reads[gaugeOf(place)], edges) !== null;
};

/** What helps, most first, by the engine's own two days ahead: an act that changes nothing in them is left out, and so is one that harms something else where this one is to be put right. */
export function adviceOn(place: Place, tank: LabTank, isRunning: boolean, tried: (remedy: Remedy) => Tried): Advice {
  const wrong = isWrong(place, tank);
  const heading = wrong || isSpecies(place) ? 'What to do' : 'What would move it';
  if (isSpecies(place) && !wrong) return { heading, says: costsOf(place, tank).length > 0 ? 'Nothing. Only its age is costing it.' : 'Nothing. No harm here is costing it anything.', answers: [] };
  const remedies = remediesFor(place, tank);
  const none = { heading, answers: [], says: wrong ? 'Nothing a hand does here puts it right within two days.' : 'Nothing is wrong, and nothing a hand does here moves it within two days.' };
  if (remedies.length === 0) return none;
  if (isRunning) return { heading, says: `Pause to see what ${wrong ? 'helps' : 'moves it'}.`, answers: [] };
  const runs = remedies.map((remedy) => ({ remedy, ...tried(remedy) }));
  if (runs.some(({ left, done }) => left === undefined || done === undefined)) return { heading, says: `Trying ${remedies.length === 1 ? 'one act' : `${remedies.length} acts`} two days ahead…`, answers: [] };
  const answers = runs
    .flatMap(({ remedy, left, done }) => {
      if (!left || !done || (wrong && doesHarm(tank, remedy.reach, left, done))) return [];
      const told = isSpecies(place) ? easing(place, left, done) : { effect: effectOn(place, tank, left, done), result: resultFor(place, remedy.reach, tank, left, done) };
      return told.effect > 0 ? [{ remedy, ...told }] : [];
    })
    .sort((a, b) => b.effect - a.effect)
    .filter(({ remedy: { hand } }, i, all) => all.findIndex((other) => other.remedy.hand === hand) === i)
    .slice(0, ROOM);
  if (answers.length === 0) return runs.every(({ left, done }) => !left || !done) ? { heading, says: 'The two days ahead did not run.', answers } : none;
  return { heading, says: wrong ? null : 'Nothing is wrong with it.', answers };
}
