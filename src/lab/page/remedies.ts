import { getHourOfDay, type SimulationState } from '../../index.js';
import type { ReadingId } from '../../readings/index.js';
import { isOut, severityOf, sideOut, type Severity } from '../bands/bands.js';
import { GAUGES, gaugeOf, say, sayWithUnit, type GaugeId } from '../bands/gauges.js';
import { drawingOf, isAnimal, type Species } from '../draw/catalogue.js';
import type { Control } from '../hands/hand.js';
import type { Forecast, Hours } from '../hands/forecast.js';
import { capital, mean, uncapital } from '../figures.js';
import { DEVICES, DEVICE_IDS } from '../hands/devices.js';
import { HANDS, RINSE, reached, titleOf, type Act } from '../hands/index.js';
import { stoppedIn } from '../hands/record.js';
import { hourSays, meetsAfter, outcome } from '../hands/verdict.js';
import { hungerOf, memberOf, tollOn } from '../lenses/condition.js';
import { JUDGED_AS, isJudged, outOf, type Judged, type Out } from '../lenses/judging.js';
import { limitsOf, nearerSide } from '../lenses/limits.js';
import { allowed, costOf, isRinseHarmful, isWorthIt, lastsBy, leftOff, livesBy, onlyGrows, priceOf, putsRight, restartsFor, waysOf, type Price } from '../lenses/mends.js';
import { once } from '../once.js';
import { speciesHeld } from '../lenses/species.js';
import { standingOf } from '../lenses/standing.js';
import type { DeviceId, HandId, LabTank, Reach } from '../terms.js';
import { isConditionOf } from './balance.js';
import { colonyIn, isSpecies, type Place } from './places.js';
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

/** The figure a harm comes from, and the side it harms from; null where no figure of the tank's has it. */
function behind(by: string, species: Species, tank: LabTank): Pick<Out, 'gauge' | 'side'> | null {
  const limit = EASES[by] ? undefined : limitsOf(tank, species).find(({ harm }) => harm === by);
  const gauge = limit && gaugeOf(limit.reading);
  return gauge && isJudged(gauge) ? { gauge, side: nearerSide(limit) } : null;
}

function restartsAgainst(by: string, species: Species, tank: LabTank): DeviceId[] {
  const figure = behind(by, species, tank);
  return figure ? restartsFor(figure.gauge, stoppedIn(tank), figure.side) : [];
}

/** What puts right the figure a harm comes from. */
function actsAgainst(by: string, species: Species, tank: LabTank): readonly Act[] {
  if (EASES[by]) return EASES[by][isAnimal(species) ? 'animal' : 'plant'];
  const figure = behind(by, species, tank);
  return figure ? [...restartsAgainst(by, species, tank), ...putsRight(figure.gauge, figure.side)] : [];
}

const isHungry = (species: Species, tank: LabTank): boolean => isOut(hungerOf(tank, species));

/** Hunger comes before what it costs: a reserve that is nearly gone is to be filled before it takes a point. */
const actsFor = (species: Species, tank: LabTank): Act[] =>
  [...new Set([...(isHungry(species, tank) ? ['starvation'] : []), ...costsOf(species, tank)])]
    .filter((by) => by !== 'age')
    .slice(0, GRAVEST)
    .flatMap((by) => actsAgainst(by, species, tank));

/** What a place is advised on: the condition of a colony is its species', told in both their sections. */
function subjectOf(place: Place, { state }: LabTank): Place {
  if (isSpecies(place)) return place;
  return colonyIn(place) && isCondition(place) ? (state.colonies.find(({ species }) => species === colonyIn(place))?.species ?? place) : place;
}

/** The figure a reading is judged by, and the side of its band it is out on: null where it is in it. */
function wrongAt(reading: ReadingId, tank: LabTank): Out | null {
  const { reads, edges } = standingOf(tank);
  const gauge = gaugeOf(reading);
  const judged = isJudged(gauge) ? gauge : (JUDGED_AS as Partial<Record<GaugeId, Judged>>)[gauge];
  if (!judged || sideOut(gauge, reads[gauge], edges) === null) return null;
  return outOf(judged, reads[judged === 'crawlerCondition' ? gauge : judged], edges);
}

/** The acts a place may be put right by, or that move a reading nothing is wrong with. */
function actsOn(place: Place, tank: LabTank): readonly Act[] {
  if (isSpecies(place)) return actsFor(place, tank);
  const wrong = wrongAt(place, tank);
  const restarts = restartsFor(gaugeOf(place), stoppedIn(tank), wrong?.side);
  if (!wrong) return [...restarts, ...WORDS[place].acts];
  const isOne = isConditionOf(place);
  return [...restarts, ...(isOne ? speciesHeld(tank).flatMap(({ species }) => (isOne(species) ? actsFor(species, tank) : [])) : putsRight(wrong.gauge, wrong.side))];
}

/** Every act that might move a reading, or ease what harms a species: whether it does is for the engine to say. */
export const remediesFor = once((tank: LabTank, place: Place): Remedy[] => {
  const reaches = new Map(actsOn(subjectOf(place, tank), tank).flatMap((act) => triesOf(act, tank)).map((reach) => [JSON.stringify(reach), reach]));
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
  /** What it costs on the way there, for what is worth doing all the same. */
  cost?: string;
}

/** What there is to do about a place, once every act has been tried. */
export interface Advice {
  heading: string;
  says: string | null;
  answers: Answer[];
}

const apart = (left: Hours, done: Hours): number[] => left.map((value, hour) => (done[hour] ?? 0) - (value ?? 0));

/** What an act does to a reading: at once, and over the two days after it. */
function resultFor(reading: ReadingId, reach: Reach, { state }: Pick<LabTank, 'state'>, left: Forecast, done: Forecast): string {
  const gauge = gaugeOf(reading);
  const [before, after] = [GAUGES[gauge].read(state), GAUGES[gauge].read(reached(state, reach))];
  const atOnce = say(gauge, before) === say(gauge, after) ? null : `${say(gauge, before)} to ${sayWithUnit(gauge, after)} at once.`;
  const met = meetsAfter(gauge, left[gauge], done[gauge]);
  if (atOnce && met !== null) return `${atOnce} Back where it would have been by ${hourSays(getHourOfDay(state), met)}.`;
  const moved = apart(left[gauge], done[gauge]).map(Math.abs);
  const isMostAtOnce = moved[0] === Math.max(...moved);
  if (atOnce && isMostAtOnce && moved.at(-1)! < 10 ** -GAUGES[gauge].digits) return atOnce;
  const later = atOnce && isMostAtOnce ? `${sayWithUnit(gauge, done[gauge].at(-1)!)} in two days, ${say(gauge, left[gauge].at(-1))} if you leave it.` : outcome(gauge, left[gauge], done[gauge], getHourOfDay(state));
  return [atOnce, later].filter(Boolean).join(' ');
}

/** Points of a condition, or of a reserve, an act has to be good for in two days to be worth a word. */
const SPARES = 1.5;

const isCondition = (reading: ReadingId): boolean => isConditionOf(reading) !== undefined;

/** How far an act moves a reading over its two days: toward its band where it is out of it, and either way where it is not. Nothing where that is too little to advise. */
function effectOn(reading: ReadingId, wrong: Out | null, left: Forecast, done: Forecast): number {
  const gauge = gaugeOf(reading);
  const moved = apart(left[gauge], done[gauge]);
  if (isCondition(reading) && Math.abs(moved.at(-1)!) < SPARES) return 0;
  if (wrong) return isWorthIt(wrong, left[wrong.gauge], done[wrong.gauge]) ? (wrong.side === 'low' ? 1 : -1) * mean(moved) : 0;
  const lasts = lastsBy(gauge, left[gauge], done[gauge]);
  return onlyGrows(gauge) ? lasts : Math.abs(lasts);
}

/** What an act does for the weakest of a species, or for the reserve of one that goes hungry: it is filled long before a point is made back. */
function easing(species: Species, tank: LabTank, left: Forecast, done: Forecast): { effect: number; result: string } {
  const after = (run: Forecast, of: 'weakest' | 'fed'): number => run[of][species]?.at(-1) ?? 0;
  const told = (of: 'weakest' | 'fed', what: string): { effect: number; result: string } => {
    const [was, is] = [after(left, of), after(done, of)];
    return { effect: is - was > SPARES ? is - was : 0, result: `${what} ${is.toFixed(0)}${of === 'fed' ? '%' : ''} in two days, ${was.toFixed(0)} if you leave it.` };
  };
  const condition = told('weakest', 'Condition');
  return condition.effect > 0 || !isHungry(species, tank) ? condition : told('fed', 'Reserve');
}

/** The most an act does for the weakest of any of the species a condition averages, so that it is judged there as in their own sections. */
function easingAny(isOne: (species: Species) => boolean, tank: LabTank, left: Forecast, done: Forecast): ReturnType<typeof easing> {
  const all = speciesHeld(tank).flatMap(({ species }) => (isOne(species) ? [{ species, ...easing(species, tank, left, done) }] : []));
  const { species, effect, result } = all.reduce((a, b) => (b.effect > a.effect ? b : a));
  return { effect, result: all.length > 1 ? `${capital(drawingOf(species).many)}: ${uncapital(result)}` : result };
}

/** How badly a place stands: null for one in its band, or with none. */
function severityAt(place: Place, tank: LabTank): Severity | null {
  if (!isSpecies(place)) return wrongAt(place, tank)?.severity ?? null;
  const severity = speciesHeld(tank).find(({ species }) => species === place)?.severity ?? null;
  return isOut(severity) ? severity : remediesFor(tank, place).length > 0 ? 'watch' : null;
}

function nothingFor(costs: readonly string[]): string {
  if (costs.length === 0) return 'Nothing. No harm here is costing it anything.';
  return costs.every((by) => by === 'age') ? 'Nothing. Only its age is costing it.' : 'Nothing you can do eases what is costing it.';
}

const IDLE = 'Nothing you can do makes much difference within two days.';

/** What could be done but for its price, and what that is. */
const tooDear = (title: string, { says }: Price, isWrong: boolean): string => `What would ${isWrong ? 'help' : 'move it'} costs more than it brings. ${title}: ${uncapital(says!)}`;

/**
 * What helps, most first, by the engine's own two days ahead: an act that changes
 * nothing in them is left out, and so is one that harms anything else here. A device
 * that was stopped comes before them all where the tank lives by it, or where it
 * moves the figure, with what starting it costs.
 */
export function adviceOn(asked: Place, tank: LabTank, isRunning: boolean, tried: (remedy: Remedy) => Tried): Advice {
  const place = subjectOf(asked, tank);
  const { state } = tank;
  const severity = severityAt(place, tank);
  const wrong = severity !== null;
  const heading = wrong || isSpecies(place) ? 'What to do' : 'What would move it';
  if (isSpecies(place) && !wrong) return { heading, says: nothingFor(costsOf(place, tank)), answers: [] };
  const remedies = remediesFor(tank, place);
  const isSafe = !isSpecies(place) && severityOf(gaugeOf(place), standingOf(tank).reads[gaugeOf(place)], standingOf(tank).edges) === 'safe';
  const isRinseWaiting = !isSpecies(place) && WORDS[place].acts.includes(RINSE) && isRinseHarmful(state);
  const idle = isRinseWaiting
    ? 'Leave the rinse until the filter runs again. On one that stands still it only costs bacteria.'
    : wrong
      ? IDLE
      : `${isSafe ? 'It is in its band, and nothing' : 'Nothing'} worth doing here moves it within two days.`;
  if (remedies.length === 0) return { heading, says: idle, answers: [] };
  if (isRunning) return { heading, says: `Pause to see what ${wrong ? 'helps' : 'moves it'}.`, answers: [] };
  const runs = remedies.map((remedy) => ({ remedy, ...tried(remedy) }));
  if (runs.some(({ left, done }) => left === undefined || done === undefined)) return { heading, says: `Trying ${remedies.length === 1 ? 'one act' : `${remedies.length} acts`} two days ahead…`, answers: [] };
  const mended = isSpecies(place) ? null : wrongAt(place, tank);
  const isOne = isSpecies(place) ? undefined : isConditionOf(place);
  const stopped = isSpecies(place) ? costsOf(place, tank).flatMap((by) => restartsAgainst(by, place, tank)) : restartsFor(gaugeOf(place), stoppedIn(tank), mended?.side);
  const restarts: (Answer & { device: DeviceId; isVital: boolean })[] = [];
  const moving: { remedy: Remedy; effect: number; result: string; price: Price }[] = [];
  for (const { remedy, left, done } of runs) {
    if (!left || !done) continue;
    const after = reached(state, remedy.reach);
    const { effect, result } = isSpecies(place)
      ? easing(place, tank, left, done)
      : isOne && mended
        ? easingAny(isOne, tank, left, done)
        : { effect: effectOn(place, mended, left, done), result: resultFor(place, remedy.reach, tank, left, done) };
    const device = stopped.find((each) => each === remedy.reach.hand);
    const isVital = device !== undefined && livesBy(device, { state, left });
    if (device && (isVital || effect > 0)) {
      const cost = costOf(state, after, { left, done });
      restarts.push({ remedy, device, isVital, result: effect > 0 ? result : `${leftOff(device, { state, left })!.says}.`, ...(cost && { cost }) });
    } else if (effect > 0) moving.push({ remedy, effect, result, price: priceOf(mended, state, after, { left, done }) });
  }
  const byEffect = [...moving].sort((a, b) => b.effect - a.effect);
  const hands = [...new Set(byEffect.map(({ remedy }) => remedy.reach.hand))];
  const answers = [
    ...restarts.map(({ remedy, result, cost }): Answer => ({ remedy, result, ...(cost && { cost }) })),
    ...hands
      .flatMap((hand) => allowed(byEffect.filter(({ remedy }) => remedy.reach.hand === hand), severity).slice(0, 1))
      .sort((a, b) => b.effect - a.effect)
      .map(({ remedy, result }): Answer => ({ remedy, result })),
  ].slice(0, ROOM);
  const vital = restarts.find(({ isVital }) => isVital);
  if (vital && !wrong) return { heading: 'What to do', says: `${isSafe ? 'It is in its band, but the' : 'The'} ${uncapital(DEVICES[vital.device].name)} is off.`, answers };
  if (answers.length > 0) return { heading, says: isSafe ? 'It is in its band.' : null, answers };
  if (runs.every(({ left, done }) => !left || !done)) return { heading, says: 'The two days ahead did not run.', answers };
  return { heading, says: byEffect[0] ? tooDear(byEffect[0].remedy.title, byEffect[0].price, wrong) : idle, answers };
}
