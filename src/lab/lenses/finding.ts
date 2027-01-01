import { isColonySpecies, isPowered, toFahrenheit, type SimulationState } from '../../index.js';
import { dayOf } from '../../keeper/index.js';
import { kin, theKin, type Severity, type Side } from '../bands/bands.js';
import { GAUGES, inSentence, sayEdge, sayEdgeWithUnit, sayWithUnit, type GaugeId } from '../bands/gauges.js';
import { drawingOf, isAnimal, type Species } from '../draw/catalogue.js';
import { DAY, capital, hourName, lasting, listed } from '../figures.js';
import { lacksPower } from '../hands/devices.js';
import { feedingOf, gramsOf } from '../hands/feeding.js';
import type { LabTank } from '../terms.js';
import { pushed } from './movers.js';
import { calm } from './calm.js';
import { conditionsOf, fallingAmong, judgeOf, tollOn, type Judge } from './condition.js';
import { deathsWith, habitOf, swingsIn, swingsOf, wrongsOf, type Judged, type Out, type Swing, type Wrong } from './judging.js';
import { lensFor, stockOf, type LensId } from './lenses.js';
import { pullOnPhSays } from './pulls.js';
import { FILTERED, filterStops } from './record.js';
import { standingOf } from './standing.js';
import { sayCostOf, sayToll } from './tolls.js';

/** What each figure is said to be doing once it is out of its band on a side. */
type Says = { [S in Side]?: (value: string) => string };

const SENTENCES = {
  bodies: { high: () => 'The dead are still in the tank' },
  freeAmmonia: { high: (v) => `Free ammonia is standing at ${v}` },
  nitrite: { high: (v) => `Nitrite is standing at ${v}` },
  oxygen: { low: (v) => `Oxygen is down to ${v}`, high: (v) => `Oxygen is up at ${v}` },
  temperature: { low: (v) => `The water is cold, at ${v}`, high: (v) => `The water is hot, at ${v}` },
  co2: { low: (v) => `CO₂ is down to ${v}`, high: (v) => `CO₂ is up at ${v}` },
  ammonia: { high: (v) => `Ammonia is standing at ${v}` },
  ph: { low: (v) => `pH is down to ${v}`, high: (v) => `pH is up at ${v}` },
  nitrate: { high: (v) => `Nitrate has built up to ${v}` },
  level: { low: (v) => `The tank is only ${v} full` },
  weakestFish: { low: (v) => `The weakest fish is down to ${v} condition` },
  crawlerCondition: { low: (v) => `Snails and shrimp are down to ${v} condition` },
  weakestPlant: { low: (v) => `The weakest plant is down to ${v} condition` },
  fishFed: { low: (v) => `The fish are hungry, with ${v} of their reserves left` },
  kh: { low: (v) => `KH is down to ${v}`, high: (v) => `KH is up at ${v}` },
  gh: { low: (v) => `The water is soft, at ${v}`, high: (v) => `The water is hard, at ${v}` },
  phosphate: { high: (v) => `Phosphate has built up to ${v}` },
  waste: { high: (v) => `${v} of waste is loose in the water` },
  mulm: { high: (v) => `The bed holds ${v} of mulm` },
  greenWater: { high: (v) => `The water is ${v} green` },
  film: { high: (v) => `Film covers ${v} of the glass` },
} as const satisfies Record<Judged, Says>;

export interface Finding {
  /** The lens it belongs to; none for a tank with nothing to say of one. */
  lens: LensId | null;
  /** The figure it is about, and the side it is out on. */
  at: { gauge: GaugeId; side: Side; /** Whose figure it is, where it is one species'. */ species?: Species } | null;
  severity: Severity;
  chip: string;
  sentence: string;
  /** What is safe, why it stands where it does, and what that costs, a sentence or two each. */
  lines: string[];
}

/** What only spoils the look of a tank, or feeds what does. */
const MERELY_MUCH: readonly GaugeId[] = ['phosphate', 'waste', 'mulm', 'greenWater', 'film', 'gh', 'kh'];

const FOUL = 'They rot where they lie, and foul the water for whoever is left.';

function bandOf({ gauge, side, edge: { watch, alert, who } }: Pick<Out, 'gauge' | 'side' | 'edge'>): string {
  const [isLow, at, far] = [side === 'low', sayEdge(gauge, watch), sayEdge(gauge, alert)];
  if (who) return `${capital(kin(who))} ${isLow ? 'need at least' : 'can take up to'} ${sayEdgeWithUnit(gauge, watch)}.`;
  const safe = `Safe is ${isLow ? 'over' : 'under'} ${at}.`;
  if (at === far) return safe;
  return `${safe} ${isLow ? 'Under' : 'Past'} ${far} is ${MERELY_MUCH.includes(gauge) ? `far too ${isLow ? 'little' : 'much'}` : 'dangerous'}.`;
}

/** Hours a filter that was off is still told of after it came back. */
const REMEMBERED = 5 * DAY;

function filterSays(tank: LabTank): string | null {
  const { tick, equipment } = tank.state;
  const stop = filterStops(tank).at(-1);
  if (!stop || (isPowered(equipment.filter) && tick - stop.until > REMEMBERED)) return null;
  if (lacksPower(tank.state, 'filter')) return tick === stop.from ? 'The filter just lost its power.' : `The filter has had no power for ${lasting(tick - stop.from)}.`;
  if (!equipment.filter.enabled) return tick === stop.from ? 'The filter was just switched off.' : `The filter has been off for ${lasting(tick - stop.from)}.`;
  return `The filter was off for ${lasting(stop.until - stop.from)}, until ${lasting(tick - stop.until)} ago.`;
}

/** Something a keeper would point at, beside what the hour moved. */
function pointsAt({ gauge, side }: Out, tank: LabTank): string[] {
  const { equipment, environment, resources } = tank.state;
  const uneaten = resources.food.grams;
  const isFouled = ['freeAmmonia', 'ammonia', 'waste', 'oxygen'].includes(gauge) && uneaten > 0.1 && uneaten > gramsOf(feedingOf(tank.keeper), tank.state);
  const room = `${toFahrenheit(environment.roomTemperature).toFixed(0)} °F`;
  return [
    ...(FILTERED.includes(gauge) ? [filterSays(tank)] : []),
    isFouled ? `${sayWithUnit('food', uneaten)} of food lies uneaten.` : null,
    gauge === 'temperature' ? (side === 'low' && !isPowered(equipment.heater) ? `${lacksPower(tank.state, 'heater') ? 'The heater has no power' : 'No heater is running'}, and the room is at ${room}.` : `The room is at ${room}.`) : null,
  ].filter((says) => says !== null);
}

/** Why a figure stands where it does, by the hour behind it. */
function whyOf(out: Out, tank: LabTank): string[] {
  const { gauge, side } = out;
  const { hour, state } = tank;
  const stock = stockOf(gauge);
  if (gauge === 'bodies') return [];
  const moved = !hour ? [] : gauge === 'ph' ? [pullOnPhSays(side, hour, state)] : stock ? [pushed(stock, side, hour, state)] : [];
  const says = [...pointsAt(out, tank), ...moved].join(' ');
  return says ? [says] : [];
}

const manyOf = (species: readonly Species[]): string => listed(species.map((one) => drawingOf(one).many));

/** Why some figures go round with the lamp, where the tank has what makes them. */
function roundOf({ gauge, side }: Swing, { plants, equipment }: SimulationState): string[] {
  const turn = `${gauge} ${side}`;
  if (turn === 'oxygen low') return ['Everything here breathes all night, and with the lamp off only the surface lets oxygen in.'];
  if (plants.length === 0) return [];
  if (turn === 'ph high') return ['By day the plants strip the CO₂ and pH climbs. At night everyone breathes it back.'];
  if (turn === 'ph low' && isPowered(equipment.co2Generator)) return ['By day the CO₂ system pulls pH down. It climbs back once that stops.'];
  if (turn === 'oxygen high') return ['By day the plants make oxygen faster than the surface can let it out.'];
  return turn === 'co2 low' ? ['By day the plants take CO₂ faster than it comes in.'] : [];
}

/** What a tank calm now went through in the day behind it. */
function swung(tank: LabTank, swing: Swing): Finding {
  const { gauge, side, value, tick, edge } = swing;
  const { name } = GAUGES[gauge];
  const [isLow, habit, hour] = [side === 'low', habitOf(tank, swing), hourName(tick % DAY)];
  const past = `${isLow ? 'under' : ''} ${sayEdgeWithUnit(gauge, edge.watch)}`.trim();
  const hadFilterOff = FILTERED.includes(gauge) ? filterSays(tank) : null;
  const [was, now] = [sayWithUnit(gauge, value), sayWithUnit(gauge, standingOf(tank).reads[gauge])];
  return {
    lens: lensFor(gauge),
    at: { gauge, side },
    severity: 'safe',
    chip: 'In band now',
    sentence: habit ? `${name} ${isLow ? 'drops' : 'passes'} ${past} every ${habit}` : `${name} ${isLow ? 'dropped' : 'passed'} ${past} at ${hour}`,
    lines: [`It was ${isLow ? 'down' : 'up'} to ${was} ${habit ? `at ${hour}` : 'then'}, and is ${now} now. ${bandOf(swing)}`, ...(hadFilterOff ? [hadFilterOff] : habit ? roundOf(swing, tank.state) : [])],
  };
}

/** What in the water can kill whoever lives in it. */
const KILLS: readonly GaugeId[] = ['freeAmmonia', 'nitrite', 'oxygen', 'temperature', 'co2', 'ammonia', 'ph', 'nitrate', 'level', 'gh'];

function lost(tank: LabTank): Finding {
  const { lost: all, isEmpty } = standingOf(tank);
  const { tick: now } = tank.state;
  const [first] = [...all].sort((a, b) => b.tick - a.tick);
  const isOfPlants = first!.gauges.includes('weakestPlant');
  const [worst] = isOfPlants ? [] : swingsIn(tank, first!.tick - DAY, first!.tick).filter(({ gauge }) => KILLS.includes(gauge));
  const cause = isOfPlants ? (isPowered(tank.state.equipment.light) ? null : `${lacksPower(tank.state, 'light') ? 'The lamp has no power' : 'No lamp is burning'}, and no plant lives long in the dark.`) : filterSays(tank);
  return {
    lens: 'life',
    at: { gauge: first!.gauges[0]!, side: 'low' },
    severity: 'alert',
    chip: 'Died out',
    sentence: isEmpty ? 'Everything here has died' : `${capital(listed(all.map(({ species }) => `the ${manyOf(species)}`)))} have died`,
    lines: [
      ...all.map(({ species, tick }) => `The last of the ${manyOf(species)} died on day ${dayOf(tick)}, ${now === tick ? 'this hour' : `${lasting(now - tick)} ago`}.`),
      ...(cause ? [cause] : []),
      ...(worst ? [`In the day before, ${inSentence(worst.gauge)} ${worst.side === 'low' ? 'was down to' : 'reached'} ${sayWithUnit(worst.gauge, worst.value)}.`] : []),
    ],
  };
}

interface Weak {
  species: Species;
  id: string;
  /** What the rest of them stand at. */
  rest: string[];
}

/** The weakest of some, and what all of them average. */
function weakest({ fish, plants, colonies }: SimulationState, { gauge }: Wrong): Weak | null {
  const kinds: Partial<Record<GaugeId, { species: Species; id: string; condition: number }[]>> = {
    weakestFish: fish.map(({ species, id, health }) => ({ species, id, condition: health })),
    weakestPlant: plants,
    crawlerCondition: colonies.map(({ species, condition }) => ({ species, id: species, condition })),
  };
  const all = kinds[gauge];
  if (!all || all.length === 0) return null;
  const { species, id } = all.reduce((a, b) => (b.condition < a.condition ? b : a));
  const mean = all.reduce((sum, { condition }) => sum + condition, 0) / all.length;
  return { species, id, rest: all.length > 1 && gauge !== 'crawlerCondition' ? [`All ${all.length} ${gauge === 'weakestFish' ? 'fish' : 'plants'} average ${mean.toFixed(0)}%.`] : [] };
}

const isLine = (line: string | null): line is string => line !== null;

/** Some species with one or more falling: how many of them are, what took it from the weakest of those, and where that one stands. */
function fall(tank: LabTank, gauge: GaugeId, falling: readonly Species[]): Pick<Finding, 'at' | 'chip' | 'sentence' | 'lines'> {
  const [{ species, judge }] = falling.map((each) => ({ species: each, judge: judgeOf(tank, each)! })).sort((a, b) => a.judge.condition - b.judge.condition) as [{ species: Species; judge: Judge }];
  const { toll, condition, isWeakest } = judge;
  const isAll = falling.every((each) => fallingAmong(tank, each) === 'all');
  const isOne = falling.length === 1 && fallingAmong(tank, species) === 'one';
  const { one, many } = drawingOf(species);
  const isColony = isColonySpecies(species);
  const isLone = !isColony && conditionsOf(tank.state, species).length === 1;
  const together = falling.every(isAnimal) ? theKin(falling) : `the ${manyOf(falling)}`;
  const among = falling.length > 1 ? `the ${many}` : 'them';
  const [from, who]: [string, 'it' | 'they'] = isColony ? [among, 'they'] : isLone || isOne ? [falling.length > 1 ? `the ${one}` : 'it', 'it'] : [`${isWeakest ? 'the weakest' : 'one'} of ${among}`, 'it'];
  const now = `${capital(who)} ${who === 'it' ? 'is' : 'are'} at ${sayWithUnit(gauge, condition)} now.`;
  return {
    at: { gauge, side: 'low', species },
    chip: 'Watch, falling',
    sentence:
      falling.length > 1
        ? `${isAll ? capital(together) : falling.length > 2 ? `Some of ${falling.length} species here` : `Some of ${together}`} are losing condition`
        : isLone
          ? `The ${one} is losing condition`
          : isAll || !isOne
            ? `${isAll ? 'The' : 'Some of the'} ${many} are losing condition`
            : `${isWeakest ? `The weakest ${one}` : `One of the ${many}`} is losing condition`,
    lines: [sayToll(toll, from, who), now].filter(isLine),
  };
}

/** Some species with little left of their reserve, while the fish together have enough. */
function hunger(tank: LabTank, { gauge, side, severity, value, edge }: Wrong, hungry: readonly Species[]): Pick<Finding, 'at' | 'chip' | 'sentence' | 'lines'> {
  const [species] = hungry as [Species];
  const isLone = !isColonySpecies(species) && conditionsOf(tank.state, species).length === 1;
  const who = hungry.length > 1 ? manyOf(hungry) : isLone ? drawingOf(species).one : drawingOf(species).many;
  const toll = judgeOf(tank, species)?.toll;
  return {
    at: { gauge, side, species },
    chip: severity === 'alert' ? 'Alert, starving' : 'Watch, hungry',
    sentence: `The ${who} ${hungry.length === 1 && isLone ? 'is' : 'are'} ${severity === 'alert' ? 'starving' : 'hungry'}, with ${sayWithUnit(gauge, value)} of ${isLone ? 'its' : 'their'} reserve left`,
    lines: [`Well fed is over ${sayEdgeWithUnit(gauge, edge.watch)}. Under ${sayEdgeWithUnit(gauge, edge.alert)} there is next to nothing left to live on.`, toll ? sayToll(toll, isLone ? 'it' : 'them', isLone ? 'it' : 'they') : null].filter(isLine),
  };
}

/** How much further toward its alert line a figure has to have been in the last day, of the way there from its band, for that to be told beside where it stands. */
const NEARER = 0.25;

function wasWorse(tank: LabTank, { gauge, side, far }: Out): string {
  const { tick } = tank.state;
  const worst = swingsIn(tank, tick - DAY, tick).find((swing) => swing.gauge === gauge && swing.side === side);
  return worst && worst.far - far >= NEARER ? ` It was ${side === 'low' ? 'down' : 'up'} to ${sayWithUnit(gauge, worst.value)} at ${hourName(worst.tick % DAY)}.` : '';
}

function wrong(tank: LabTank, out: Wrong): Finding {
  const { gauge, side, severity, value, edge, falling, hungry } = out;
  if (out.lost) return lost(tank);
  const about = { lens: lensFor(gauge), at: { gauge, side }, severity };
  if (falling) return { ...about, ...fall(tank, gauge, falling) };
  if (hungry) return { ...about, ...hunger(tank, out, hungry) };
  const least = weakest(tank.state, out);
  const isCrew = gauge === 'crawlerCondition';
  const toll = least && tollOn(tank, least.species, least.id);
  const isDying = Math.round(value) === 0;
  const theLeast = least && (isCrew ? `The ${drawingOf(least.species).many} are` : `The weakest ${drawingOf(least.species).one} is`);
  return {
    ...about,
    at: { gauge, side, ...(least && { species: least.species }) },
    chip: `${severity === 'alert' ? 'Alert' : 'Watch'}, ${side === 'low' ? 'under' : 'over'} ${sayEdge(gauge, edge[severity])}`,
    sentence: theLeast ? `${theLeast} ${isDying ? 'about to die' : `down to ${sayWithUnit(gauge, value)} condition`}` : (SENTENCES[gauge] as Says)[side]!(sayWithUnit(gauge, value)),
    lines: least ? [toll && (isCrew ? sayToll(toll, 'them', 'they') : sayToll(toll, 'it', 'it')), ...least.rest, bandOf(out)].filter(isLine) : gauge === 'bodies' ? [`${sayWithUnit(gauge, value)} of them. ${FOUL}`] : [`${bandOf(out)}${wasWorse(tank, out)}`, ...whyOf(out, tank), sayCostOf(gauge, side, tank, deathsSay(tank, out))].filter(isLine),
  };
}

function deathsSay(tank: LabTank, out: Wrong): string | null {
  const deaths = deathsWith(tank, out);
  if (!deaths) return null;
  const { count, last } = deaths;
  const when = tank.state.tick === last ? 'this hour' : `${lasting(tank.state.tick - last)} ago`;
  const past = `${out.side === 'low' ? 'under' : 'over'} ${sayEdgeWithUnit(out.gauge, out.edge.watch)}`;
  return `${count === 1 ? 'One death' : `${count} deaths`} on record came while it was ${past}, ${count === 1 ? '' : 'the last '}${when}.`;
}

const isIn =
  (lens: LensId | undefined) =>
  ({ gauge }: { gauge: GaugeId }): boolean =>
    lens === undefined || lensFor(gauge) === lens;

/** What is most wrong with a tank, or with what one lens reads of it; where nothing is, what the day behind it went through. */
export function findingOf(tank: LabTank, lens?: LensId): Finding {
  const [first] = wrongsOf(tank).filter(isIn(lens));
  if (first) return wrong(tank, first);
  const [swing] = swingsOf(tank).filter(isIn(lens));
  return swing ? swung(tank, swing) : { at: null, severity: 'safe', ...calm(tank, lens ?? null) };
}
