import { DEFAULT_CONFIG, HARDSCAPE_TANNINS, fishSize, readPlantLight, type SimulationState } from '../../index.js';
import { READINGS, type ReadingId } from '../../readings/index.js';
import { drawingOf, isAnimal, type Species } from '../draw/catalogue.js';
import { hourName } from '../figures.js';
import type { Severity } from '../bands/bands.js';
import { GAUGES, billions as inBillions, say, type GaugeId } from '../bands/gauges.js';
import { speciesHeld } from './species.js';
import type { LabTank } from '../terms.js';
import { sayAmount } from './amounts.js';
import { capital } from './balance.js';
import { flowIn } from './flows.js';
import { LENSES, type LeaderId, type PlaceId } from './lenses.js';
import { HARMS, notableCost, points } from './tolls.js';

export interface Leader {
  id: string;
  title: string;
  line: string;
  /** What it names: a place, or one of these animals or plants. */
  names: { place: PlaceId } | { ones: string[] };
  isWrong: boolean;
}

export type VesselStates = Partial<Record<GaugeId, Severity | null>>;

/** Billions of cells under which a filter has hardly any. */
const HARDLY = 0.1;

/** How far a figure has to have come over its record to be said to have moved. */
const MOVED = 0.05;

function trend(now: number, record: readonly number[]): string {
  const [cells, most, least] = [now, Math.max(now, ...record), Math.min(now, ...record)].map(inBillions) as [number, number, number];
  if (cells < HARDLY) return most < 2 * HARDLY ? 'hardly any' : `hardly any, down from ${most.toFixed(1)} billion`;
  const [says, from, up] = [cells.toFixed(1), most.toFixed(1), least.toFixed(1)];
  if (cells < most * (1 - MOVED) && says !== from) return `${says} billion, down from ${from}`;
  if (cells > least * (1 + MOVED) && says !== up) return least < HARDLY ? `${says} billion, up from hardly any` : `${says} billion, up from ${up}`;
  return `${says} billion, holding steady`;
}

const isOut = (severity: Severity | null | undefined): boolean => severity === 'watch' || severity === 'alert';

/** The guild that should have cleared what is standing, or both of them with nothing standing. */
function guildsWanted(states: VesselStates): ReadingId[] {
  if (isOut(states.nitrite)) return ['media_nob'];
  return isOut(states.ammonia) ? ['media_aob'] : ['media_aob', 'media_nob'];
}

/** Whether what stands in the water does so for want of the bacteria on the filter's media: they are most of those that clear it, or were more than they are. */
export function isMediaAtFault({ state, history }: Pick<LabTank, 'state' | 'history'>, states: VesselStates): boolean {
  const falls = (all: 'aob' | 'nob', onMedia: 'media_aob' | 'media_nob'): boolean => {
    const now = READINGS[onMedia].read(state);
    return now * 2 >= READINGS[all].read(state) || now < (1 - MOVED) * Math.max(...history.readings[onMedia]);
  };
  return (isOut(states.nitrite) && falls('nob', 'media_nob')) || (isOut(states.ammonia) && falls('aob', 'media_aob'));
}

const MOST_SPECIES = 4;
/** What still reads as whole. */
const WHOLE = 99.5;

function growing(species: Species, { fish }: SimulationState): string | null {
  const grown = fish.filter((one) => one.species === species).map((one) => fishSize(one) / 100);
  const mean = grown.reduce((sum, share) => sum + share, 0) / (grown.length || 1);
  return grown.length > 0 && mean < 0.95 ? `still growing, ${Math.round(100 * mean)}% of full length` : null;
}

/** Each kind that lives here, by what the hour costs it; its animals, or the plants of a tank with none. */
function species(tank: LabTank): Leader[] {
  const { state, hour } = tank;
  const held = speciesHeld(tank);
  const animals = held.filter(({ species: kind }) => isAnimal(kind));
  return (animals.length > 0 ? animals : held)
    .sort((a, b) => Number(b.severity !== 'safe') - Number(a.severity !== 'safe') || b.count - a.count)
    .slice(0, MOST_SPECIES)
    .map(({ species: kind, count, name, severity }) => {
      const own = <T extends { species: Species }>(all: readonly T[]): T[] => all.filter((one) => one.species === kind);
      const colony = own(state.colonies)[0];
      const [fish, plants] = [own(state.fish), own(state.plants)];
      const low = colony?.condition ?? Math.min(...fish.map(({ health }) => health), ...plants.map(({ condition }) => condition));
      const cost = notableCost(hour?.tolls[kind]);
      return {
        id: kind,
        title: `${count} ${name}, ${count === 1 || colony ? 'at ' : low < WHOLE ? 'the worst at ' : 'all at '}${low.toFixed(0)}`,
        line: cost ? `${HARMS[cost.by]} takes ${points(cost.perDay)} a day` : (growing(kind, state) ?? 'nothing is harming them'),
        names: { ones: colony ? Array.from({ length: Math.min(count, 40) }, (_, i) => `${kind}_${i}`) : [...fish, ...plants].map(({ id }) => id) },
        isWrong: severity !== 'safe',
      };
    });
}

const share = (part: number, whole: number): number => Math.round((100 * part) / whole);

const flowOf = (id: string, lens: 'cycle' | 'buffer', hour: NonNullable<LabTank['hour']>): number => flowIn(LENSES[lens].flows.find((flow) => flow.id === id)!, hour).amount;

const MAKE: Record<LeaderId, (tank: LabTank, states: VesselStates) => Leader[]> = {
  filterBacteria: ({ state, history }, states) => {
    const guilds = guildsWanted(states);
    const now = guilds.reduce((sum, id) => sum + (READINGS[id].read(state, DEFAULT_CONFIG) ?? 0), 0);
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
    const flow = READINGS.filter_flow.read(state);
    return [
      {
        id: 'filterFlow',
        title: filter.enabled ? 'Filter running' : 'Filter off',
        line: filter.enabled ? `turns the tank over ${(flow / state.tank.capacity).toFixed(1)} times an hour` : 'no water passes through it',
        names: { place: 'filter' },
        isWrong: false,
      },
    ];
  },
  plantLight: ({ state }) => {
    const { enabled, schedule } = state.equipment.light;
    const lit = readPlantLight(state, DEFAULT_CONFIG).map(({ needShare }, i) => ({ plant: state.plants[i]!, needShare }));
    if (lit.length === 0) return [];
    const { plant: { species: kind }, needShare } = lit.reduce((a, b) => (b.needShare < a.needShare ? b : a));
    const kin = lit.filter(({ plant }) => plant.species === kind);
    return [
      {
        id: 'plantLight',
        title: `${capital(kin.length === 1 ? drawingOf(kind).one : drawingOf(kind).many)}, ${Math.floor(100 * needShare)}% of the light they need`,
        line: enabled ? `the lamp burns ${hourName(schedule.startHour)} to ${hourName(schedule.startHour + schedule.duration)}` : 'the lamp is off',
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
