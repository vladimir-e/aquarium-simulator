import { COLONY_SPECIES, FISH_SPECIES_DATA, isColonySpecies, type FishSpecies, type LogEvent, type SimulationState } from '../../index.js';
import type { Chore, History } from '../../keeper/index.js';
import { edgesFor, edgesOf, type Edges } from '../bands/bands.js';
import { GAUGES, readAll, type Gauge, type GaugeId, type Reads } from '../bands/gauges.js';
import type { Species } from '../draw/catalogue.js';
import { DAY } from '../figures.js';
import { RECORDED_DAYS } from '../run/sampling.js';
import type { HandId, LabTank } from '../terms.js';

/** Reads a gauge off a tank's history at a sample, in the gauge's unit; null at every one for a gauge it does not record. */
export function recordOf(id: GaugeId, { readings }: Pick<History, 'readings'>): (sample: number) => number | null {
  if (id === 'crawlerCondition') {
    const crews = COLONY_SPECIES.map((species) => readings[`${species}_condition`]);
    return (sample) => {
      const held = crews.map((column) => column[sample] ?? null).filter((value) => value !== null);
      return held.length > 0 ? Math.min(...held) : null;
    };
  }
  const { of, convert = (v): number => v }: Gauge = GAUGES[id];
  if (!of) return () => null;
  const column = readings[of];
  return (sample) => {
    const value = column[sample] ?? null;
    return value === null ? null : convert(value);
  };
}

interface Kindred {
  isOne: (species: string) => boolean;
  count: (state: SimulationState) => number;
  /** Its conditions, as gauges: the one a loss is told by, and any beside it. */
  gauges: readonly GaugeId[];
  dies: LogEvent;
  /** What takes the last of them out alive. */
  takenBy: { hands: readonly HandId[]; chores: readonly Chore['type'][] };
}

const isFish = (species: string): species is FishSpecies => species in FISH_SPECIES_DATA;

const KINDS = {
  fish: {
    isOne: isFish,
    count: ({ fish }) => fish.length,
    gauges: ['weakestFish', 'fishCondition'],
    dies: 'fish-died',
    takenBy: { hands: ['removeFish', 'sellFry'], chores: [] },
  },
  crew: {
    isOne: isColonySpecies,
    count: ({ colonies }) => colonies.length,
    gauges: ['crawlerCondition'],
    dies: 'colony-died',
    takenBy: { hands: ['removeColony'], chores: [] },
  },
  plants: {
    isOne: (species) => !isFish(species) && !isColonySpecies(species),
    count: ({ plants }) => plants.length,
    gauges: ['weakestPlant', 'plantCondition'],
    dies: 'plant-died',
    takenBy: { hands: ['removePlant'], chores: ['thinPlanting', 'rescape'] },
  },
} as const satisfies Record<string, Kindred>;

/** Fish, a crew or plants that died out here. */
export interface Loss {
  /** Its conditions, the one it is told by first. */
  gauges: readonly GaugeId[];
  /** Who the last of them were. */
  species: Species[];
  tick: number;
  /** The sample that last had one alive. */
  sample: number;
}

type Recorded = Pick<LabTank, 'state' | 'history' | 'done'>;

/** When the kind that was alive at one sample and gone by the next died out; null where it was taken out instead. */
function diedOut({ state, history, done }: Recorded, { dies, takenBy }: Kindred, sample: number): number | null {
  const [last, gone] = [history.ticks[sample]!, history.ticks[sample + 1] ?? state.tick];
  const isTaken = done.some(({ tick, hand }) => tick === gone && takenBy.hands.includes(hand)) || history.chores.some(({ tick, type }) => tick >= last && tick < gone && takenBy.chores.includes(type));
  if (isTaken) return null;
  return state.logs.filter(({ event, tick }) => event === dies && tick > last && tick <= gone).at(-1)?.tick ?? gone;
}

/** Who died out here, while the days shown still hold it, or for as long as nobody is left. */
function lossesOf(tank: Recorded, isEmpty: boolean): Loss[] {
  const { state, history } = tank;
  return Object.values(KINDS).flatMap((kindred) => {
    if (kindred.count(state) > 0) return [];
    const held = Object.entries(history.alive).filter(([species]) => kindred.isOne(species));
    const sample = Math.max(-1, ...held.map(([, counts]) => counts.reduce((last, count, i) => (count > 0 ? i : last), -1)));
    const tick = sample < 0 ? null : diedOut(tank, kindred, sample);
    return tick === null || (!isEmpty && state.tick - tick > RECORDED_DAYS * DAY) ? [] : [{ gauges: kindred.gauges, species: held.filter(([, counts]) => counts[sample]! > 0).map(([species]) => species as Species), tick, sample }];
  });
}

/** The bands each sample is held to, by who lived here at it. Once everyone has died, by the last who did. */
function edgesThrough({ state, history: { ticks, alive } }: Recorded, lost: Loss[]): Edges[] {
  const held = Object.entries(alive);
  /** Which of the species on record these are, a bit each. */
  const whoOf = (isHere: (species: string, counts: number[]) => boolean): number => held.reduce((who, [species, counts], i) => (isHere(species, counts) ? who | (1 << i) : who), 0);
  const living = new Set<string>([...state.fish, ...state.colonies, ...state.plants].map(({ species }) => species));
  const byWho = new Map([[whoOf((species) => living.has(species)), edgesOf(state)]]);
  const edgesAt = (sample: number): Edges => {
    const who = whoOf((_, counts) => counts[sample]! > 0);
    const known = byWho.get(who);
    if (known) return known;
    const here = held.flatMap(([species], i) => (who & (1 << i) ? [species] : []));
    const edges = edgesFor({
      fish: here.filter(isFish).map((species) => ({ species, hardinessOffset: 0 })),
      colonies: here.filter(isColonySpecies).map((species) => ({ species })),
      plants: here.filter(KINDS.plants.isOne).length,
      liters: state.tank.capacity,
    });
    byWho.set(who, edges);
    return edges;
  };
  const last = living.size === 0 ? Math.max(-1, ...lost.map(({ sample }) => sample)) : -1;
  return ticks.map((_, sample) => edgesAt(last >= 0 ? Math.min(sample, last) : sample));
}

/** A tank as every lens judges it. */
export interface Standing {
  /** Its figures now. What died out here stands at a condition of nothing. */
  reads: Reads;
  edges: Edges;
  /** The bands at each sample of its history. */
  past: Edges[];
  lost: Loss[];
  isEmpty: boolean;
}

const known = new WeakMap<Recorded, Standing>();

export function standingOf(tank: Recorded): Standing {
  const found = known.get(tank);
  if (found) return found;
  const { state } = tank;
  const isEmpty = Object.values(KINDS).every(({ count }) => count(state) === 0);
  const lost = lossesOf(tank, isEmpty);
  const past = edgesThrough(tank, lost);
  const gone = Object.fromEntries(lost.flatMap(({ gauges }) => gauges.map((gauge) => [gauge, 0])));
  const standing: Standing = {
    reads: { ...readAll(state), ...gone },
    edges: isEmpty && lost.length > 0 ? past.at(-1)! : edgesOf(state),
    past,
    lost,
    isEmpty,
  };
  known.set(tank, standing);
  return standing;
}
