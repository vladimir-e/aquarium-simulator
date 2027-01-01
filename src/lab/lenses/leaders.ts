import { HARDSCAPE_TANNINS, fishSize, filterFlow, getFilterFlow, isPowered, type SimulationState } from '../../index.js';
import { READINGS, type ReadingId } from '../../readings/index.js';
import { drawingOf, isAnimal, type Species } from '../draw/catalogue.js';
import { DAY, capital, hourName } from '../figures.js';
import { lacksPower } from '../hands/devices.js';
import { isOut, type Severity } from '../bands/bands.js';
import { GAUGES, billions as inBillions, say, sayWithUnit, type GaugeId } from '../bands/gauges.js';
import { surroundingsOf } from '../bands/surroundings.js';
import { speciesHeld } from './species.js';
import type { LabTank } from '../terms.js';
import { sayAmount } from './amounts.js';
import { conditionsOf, hungerOf, judgeOf, reserveOf, tollsOf } from './condition.js';
import { flowIn } from './flows.js';
import { LENSES, type LeaderId, type PlaceId } from './lenses.js';
import { HARMS, notableCost, sayHarms, sayPoints } from './tolls.js';

export interface Leader {
  id: string;
  title: string;
  line: string;
  /** What it names: a place, or one of these animals or plants. */
  names: { place: PlaceId } | { ones: string[] };
  /** Who those are. */
  species?: Species;
  isWrong: boolean;
}

export type VesselStates = Partial<Record<GaugeId, Severity | null>>;

/** Billions of cells under which a filter has hardly any. */
const HARDLY = 0.1;

/** How far a figure has to have come over its record to be said to have moved. */
const TREND = 0.05;

function trend(now: number, record: readonly number[]): string {
  const [cells, most, least] = [now, Math.max(now, ...record), Math.min(now, ...record)].map(inBillions) as [number, number, number];
  if (cells < HARDLY) return most < 2 * HARDLY ? 'hardly any' : `hardly any, down from ${most.toFixed(1)} billion`;
  const [says, from, up] = [cells.toFixed(1), most.toFixed(1), least.toFixed(1)];
  if (cells < most * (1 - TREND) && says !== from) return `${says} billion, down from ${from}`;
  if (cells > least * (1 + TREND) && says !== up) return least < HARDLY ? `${says} billion, up from hardly any` : `${says} billion, up from ${up}`;
  return `${says} billion, holding steady`;
}

/** The guild that should have cleared what is standing, or both of them with nothing standing. */
function guildsWanted(states: VesselStates): ReadingId[] {
  if (isOut(states.nitrite)) return ['media_nob'];
  return isOut(states.ammonia) ? ['media_aob'] : ['media_aob', 'media_nob'];
}

/** Whether what stands in the water does so for want of the bacteria on the filter's media: they are most of those that clear it, or were more than they are. */
export function isMediaAtFault({ state, history }: Pick<LabTank, 'state' | 'history'>, states: VesselStates): boolean {
  const falls = (all: 'aob' | 'nob', onMedia: 'media_aob' | 'media_nob'): boolean => {
    const now = READINGS[onMedia].read(state);
    return now * 2 >= READINGS[all].read(state) || now < (1 - TREND) * Math.max(...history.readings[onMedia]);
  };
  return (isOut(states.nitrite) && falls('nob', 'media_nob')) || (isOut(states.ammonia) && falls('aob', 'media_aob'));
}

const MOST_SPECIES = 4;

function growing(species: Species, { fish }: SimulationState): string | null {
  const grown = fish.filter((one) => one.species === species).map((one) => fishSize(one) / 100);
  const mean = grown.reduce((sum, share) => sum + share, 0) / (grown.length || 1);
  return grown.length > 0 && mean < 0.95 ? `still growing, ${Math.round(100 * mean)}% of full length` : null;
}

/** How a species has come through its last day, told of one where that is not the one its worst condition is of. */
function faring(tank: LabTank, kind: Species): string {
  const hunger = hungerOf(tank, kind);
  if (isOut(hunger)) return `${hunger === 'alert' ? 'starving' : 'hungry'}, ${reserveOf(tank, kind)!.toFixed(0)}% of the reserve left`;
  const judge = judgeOf(tank, kind);
  if (!judge) return growing(kind, tank.state) ?? 'new here';
  const { toll, isWeakest } = judge;
  const { course } = toll;
  const one = isWeakest ? '' : 'one is ';
  const since = toll.hours >= DAY ? 'since yesterday' : `in ${toll.hours} h`;
  if (course === 'falling') return `${one}down ${sayPoints(-toll.net)} ${since}: ${sayHarms(toll)}`;
  if (course === 'settling') return `${one}settling, down ${sayPoints(-toll.net)} ${since}: ${sayHarms(toll)}`;
  if (course === 'mending') return `${one}up ${sayPoints(toll.net)} ${since}`;
  const cost = notableCost(toll);
  if (!cost) return growing(kind, tank.state) ?? (tollsOf(tank, kind).some((each) => each && notableCost(each)) ? `${one}steady` : 'nothing is harming them');
  if (!course) return `${HARMS[cost.by]} took ${sayPoints(cost.points)} ${isWeakest ? '' : 'from one '}${since}`;
  return `${one}${cost.by === 'age' ? 'steady, and getting older' : `steady against ${HARMS[cost.by]}`}`;
}

/** Each kind that lives here and how it fares; its animals, or the plants of a tank with none. */
function species(tank: LabTank): Leader[] {
  const { fish, colonies, plants } = tank.state;
  const held = speciesHeld(tank);
  const animals = held.filter(({ species: kind }) => isAnimal(kind));
  return (animals.length > 0 ? animals : held)
    .sort((a, b) => Number(isOut(b.severity)) - Number(isOut(a.severity)) || b.count - a.count)
    .slice(0, MOST_SPECIES)
    .map(({ species: kind, count, name, severity }) => {
      const isColony = colonies.some((colony) => colony.species === kind);
      const least = Math.min(...conditionsOf(tank.state, kind));
      const stand = count === 1 || isColony ? 'at' : least === 100 ? 'all at' : isOut(severity) ? 'the worst at' : 'none under';
      const low = stand === 'none under' ? Math.floor(least) : least.toFixed(0);
      return {
        id: kind,
        species: kind,
        title: `${count} ${name}, ${stand} ${low}`,
        line: faring(tank, kind),
        names: { ones: isColony ? Array.from({ length: Math.min(count, 40) }, (_, i) => `${kind}_${i}`) : [...fish, ...plants].filter((one) => one.species === kind).map(({ id }) => id) },
        isWrong: isOut(severity),
      };
    });
}

const share = (part: number, whole: number): number => Math.round((100 * part) / whole);

const flowOf = (id: string, lens: 'cycle' | 'buffer', hour: NonNullable<LabTank['hour']>): number => flowIn(LENSES[lens].flows.find((flow) => flow.id === id)!, hour).amount;

/** Where what rots lies. */
const LEFT_TO_ROT: readonly { of: GaugeId; is: string }[] = [
  { of: 'food', is: 'food nobody ate' },
  { of: 'waste', is: 'waste in the water' },
  { of: 'mulm', is: 'mulm in the bed' },
  { of: 'debris', is: 'dirt in the filter' },
];

/** The share of its rating the dirt in a filter's media holds back, in words; null where it is hardly any. */
export function sayClogged({ equipment: { filter }, tank }: SimulationState): string | null {
  const percent = share(getFilterFlow(filter.type, tank.capacity) - filterFlow(filter, tank.capacity), getFilterFlow(filter.type, tank.capacity));
  return isPowered(filter) && percent >= 1 ? `${percent}%` : null;
}

const MAKE: Record<LeaderId, (tank: LabTank, states: VesselStates) => Leader[]> = {
  filterBacteria: ({ state, history }, states) => {
    const guilds = guildsWanted(states);
    const now = guilds.reduce((sum, id) => sum + (READINGS[id].read(state) ?? 0), 0);
    const record = history.ticks.map((_, i) => guilds.reduce((sum, id) => sum + (history.readings[id][i] ?? 0), 0));
    const clears = guilds.length > 1 ? '' : guilds[0] === 'media_nob' ? ' that clear nitrite' : ' that clear ammonia';
    return [{ id: 'filterBacteria', title: `Filter bacteria${clears}`, line: trend(now, record), names: { place: 'filter' }, isWrong: isMediaAtFault({ state, history }, states) }];
  },
  glassBacteria: ({ hour }) => {
    if (!hour) return [];
    const all = hour.ledgers.ammonia.drains.reduce((sum, { amount }) => sum + amount, 0);
    const percent = share(flowOf('ammonia-glass', 'cycle', hour), all);
    if (!(percent > 0)) return [];
    return [{ id: 'glassBacteria', title: 'Bacteria on the glass', line: `take ${percent}% of the ammonia`, names: { place: 'glass' }, isWrong: false }];
  },
  rot: ({ state }, states) => {
    const all = GAUGES.rotting.read(state)!;
    if (Number(say('rotting', all)) === 0) return [];
    const grams = ({ of }: (typeof LEFT_TO_ROT)[number]): number => GAUGES[of].read(state) ?? 0;
    const { is } = LEFT_TO_ROT.reduce((a, b) => (grams(b) > grams(a) ? b : a));
    return [{ id: 'rot', title: `${sayWithUnit('rotting', all)} left to rot`, line: `most of it ${is}`, names: { place: 'bed' }, isWrong: isOut(states.waste) || isOut(states.mulm) }];
  },
  wood: ({ state, hour }) => {
    const pieces = state.equipment.hardscape.items.filter(({ type }) => type === 'driftwood');
    if (pieces.length === 0) return [];
    const taken = sayAmount('kh', hour ? flowOf('kh-wood', 'buffer', hour) : 0, state.tank.capacity);
    return [
      {
        id: 'wood',
        title: `Driftwood, ${share(pieces.reduce((sum, { tannins }) => sum + tannins, 0), pieces.length * HARDSCAPE_TANNINS.driftwood)}% of its tannins left`,
        line: taken ? `they take ${taken} dKH a day` : 'they hardly touch KH at this pace',
        names: { place: 'wood' },
        isWrong: false,
      },
    ];
  },
  filterFlow: ({ state }) => {
    const { filter } = state.equipment;
    const [flow, clogged] = [READINGS.filter_flow.read(state), sayClogged(state)];
    return [
      {
        id: 'filterFlow',
        title: lacksPower(state, 'filter') ? 'Filter without power' : !filter.enabled ? 'Filter off' : clogged ? `Filter running, slowed ${clogged} by dirt` : 'Filter running',
        line: isPowered(filter) ? `turns the tank over ${(flow / state.tank.capacity).toFixed(1)} times an hour` : 'no water passes through it',
        names: { place: 'filter' },
        isWrong: false,
      },
    ];
  },
  plantLight: ({ state }) => {
    const { light } = state.equipment;
    const { schedule } = light;
    const lit = state.plants.map((plant) => ({ plant, needShare: surroundingsOf(state).light.plants[plant.id]!.needShare }));
    if (lit.length === 0) return [];
    const { plant: { species: kind }, needShare } = lit.reduce((a, b) => (b.needShare < a.needShare ? b : a));
    const kin = lit.filter(({ plant }) => plant.species === kind);
    return [
      {
        id: 'plantLight',
        species: kind,
        title: `${capital(kin.length === 1 ? drawingOf(kind).one : drawingOf(kind).many)}, ${Math.floor(100 * needShare)}% of the light they need`,
        line: isPowered(light) ? `the lamp burns ${hourName(schedule.startHour)} to ${hourName(schedule.startHour + schedule.duration)}` : lacksPower(state, 'light') ? 'the lamp has no power' : 'the lamp is off',
        names: { ones: kin.map(({ plant }) => plant.id) },
        isWrong: false,
      },
    ];
  },
  algae: ({ state }, states) => {
    const [film, green] = (['film', 'greenWater'] as const).map((id) => say(id, GAUGES[id].read(state))) as [string, string];
    const [hasFilm, hasGreen] = [Number(film) > 0, Number(green) > 0];
    const isLittle = Math.max(Number(film), Number(green)) < 1;
    return [
      {
        id: 'algae',
        title: !hasFilm && !hasGreen ? 'No algae' : isLittle ? 'Hardly any algae' : Number(film) >= Number(green) ? `Film on ${film}% of the glass` : `The water is ${green}% green`,
        line: !hasFilm && !hasGreen ? 'clean glass, clear water' : isLittle ? (hasFilm ? `film on ${film}% of the glass` : `the water ${green}% green`) : state.plants.length > 0 ? 'algae get what the plants leave' : 'no plants to compete with it',
        names: { place: 'glass' },
        isWrong: isOut(states.film) || isOut(states.greenWater),
      },
    ];
  },
  species,
};

export const leadersOf = (ids: readonly LeaderId[], tank: LabTank, states: VesselStates): Leader[] => ids.flatMap((id) => MAKE[id](tank, states));
