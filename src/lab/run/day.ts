import { DEFAULT_CONFIG, HEALTHY_CONDITION, headCount, runHour, type ColonyFood, type Organics, type SimulationState, type VitalityResult } from '../../index.js';
import { openKeeper, type Keeper } from '../../keeper/index.js';
import type { Species } from '../draw/catalogue.js';
import { DAY } from '../figures.js';

/** What an hour did to one animal, one plant or a whole colony, in points of condition, and where it left it. */
export interface Fare {
  condition: number;
  /** What it lost, by the engine's names for what took it. */
  costs: Record<string, number>;
  /** What it was given back, by the engine's names for what gave it, and by its own reserve as `REPAIR`. */
  gains: Record<string, number>;
  /** What its surroundings would have given one with everything missing. */
  offered?: number;
  /** How many of it the fish are to have eaten in the hour, by their pace. */
  preyed?: number;
  /** A fish's structure gained, or under 0 what it burned of itself to live, as a share of it. */
  grew?: number;
  /** Grams an animal or a colony ate of each food. */
  ate?: Partial<Record<ColonyFood, number>>;
}

/** What a reserve paid to mend, beside the benefits the engine names. */
export const REPAIR = 'repair';

/** An hour as everyone who lives in a tank came out of it. */
export interface FaredHour {
  /** The tick it ended at. */
  tick: number;
  /** By species, and within one by id; a colony, which has none, goes by its species. */
  fares: Partial<Record<Species, Record<string, Fare>>>;
}

/** Points a condition has to lose over its day to be falling, and those it has to be back within to have stopped. */
const FALLS = 1;
const HOLDS = 0.5;

/** A fare as the record keeps it, with what the day that ended on it came to. */
export interface JudgedFare extends Fare {
  /** What that day did to its condition; null for one that had not lived a whole one. */
  dayNet: number | null;
  isFalling: boolean;
}

export interface JudgedHour {
  tick: number;
  fares: Partial<Record<Species, Record<string, JudgedFare>>>;
}

const totalOf = (points: Record<string, number>): number => Object.values(points).reduce((sum, each) => sum + each, 0);
export const lostIn = ({ costs }: Pick<Fare, 'costs'>): number => totalOf(costs);
export const gainedIn = ({ gains }: Pick<Fare, 'gains'>): number => totalOf(gains);

const openedAt = (fare: Fare): number => fare.condition - gainedIn(fare) + lostIn(fare);

/**
 * Whether these hours lead under good health: what is missing from a condition
 * where its benefits, earned on that, come to what it loses in a day. The hours
 * not lived yet count as harmless, or a newcomer's worst would pass for its day.
 */
function leadsUnderWell(hours: readonly Fare[]): boolean {
  const sum = (of: (fare: Fare) => number): number => hours.reduce((all, fare) => all + of(fare), 0);
  return sum(lostIn) * sum((fare) => 100 - openedAt(fare)) > (100 - HEALTHY_CONDITION) * DAY * sum(gainedIn);
}

/** A fall is a loss that does not slow from one day to the next, or that ends under good health. Any other is a condition settling. */
function judged(fare: Fare, before: readonly JudgedFare[], dayAgo: JudgedFare | undefined): JudgedFare {
  const lived = [...before, fare];
  const net = fare.condition - openedAt(lived[0]!);
  const isSteep = dayAgo?.dayNet != null && net <= dayAgo.dayNet;
  const isFalling = before.at(-1)?.isFalling ? net <= -HOLDS : net <= -FALLS && (fare.condition < HEALTHY_CONDITION || isSteep || leadsUnderWell(lived));
  return { ...fare, dayNet: lived.length === DAY ? net : null, isFalling };
}

/** The last day of a record with these hours joined to it, oldest first. */
export function recordedDay(record: readonly JudgedHour[], hours: readonly FaredHour[]): JudgedHour[] {
  let day = [...record];
  for (const { tick, fares } of hours) {
    const dayAgo = day.find((hour) => hour.tick === tick - DAY);
    const before = day.filter((hour) => hour.tick > tick - DAY);
    const joined: JudgedHour['fares'] = {};
    for (const [species, all] of Object.entries(fares) as [Species, Record<string, Fare>][]) {
      joined[species] = Object.fromEntries(
        Object.entries(all).map(([id, fare]) => [id, judged(fare, before.flatMap((hour) => hour.fares[species]?.[id] ?? []), dayAgo?.fares[species]?.[id])])
      );
    }
    day = [...before, { tick, fares: joined }];
  }
  return day;
}

/** A record with nothing of some species on it. */
export const without = (record: readonly JudgedHour[], species: readonly Species[]): JudgedHour[] =>
  record.map(({ tick, fares }) => ({ tick, fares: Object.fromEntries(Object.entries(fares).filter(([each]) => !species.includes(each as Species))) }));

const felt = (factors: readonly { key: string; amount: number }[]): Record<string, number> =>
  Object.fromEntries(factors.filter(({ amount }) => amount > 0).map(({ key, amount }) => [key, amount]));

const fareOf = ({ newCondition, breakdown: { stressors, benefits, earned, healed } }: VitalityResult): Fare => ({
  condition: newCondition,
  costs: felt(stressors),
  gains: felt([...earned, { key: REPAIR, amount: healed }]),
  offered: benefits.reduce((sum, { amount }) => sum + amount, 0),
});

const ateOf = (eaten: Partial<Record<ColonyFood, Organics>>): Fare['ate'] => Object.fromEntries(Object.entries(eaten).flatMap(([food, { grams }]) => (grams > 0 ? [[food, grams]] : [])));

/** The hour that opens from a tank, its keeper seeing to it first. */
export function faredFrom(state: SimulationState, keeper: Keeper): FaredHour {
  const opened = openKeeper(state, keeper, DEFAULT_CONFIG)(state);
  const { livestock, flora } = runHour(opened, DEFAULT_CONFIG);
  const fares: FaredHour['fares'] = {};
  const fared = (species: Species, id: string, result: VitalityResult, own: Pick<Fare, 'grew' | 'ate' | 'preyed'> = {}): void => {
    (fares[species] ??= {})[id] = { ...fareOf(result), ...own };
  };
  opened.fish.forEach(({ species, id, budget }, i) =>
    fared(species, id, livestock.vitalities[i]!, { grew: livestock.hours[i]!.fish.budget.structure / budget.structure - 1, ate: ateOf(livestock.eaten[i]!), preyed: -Math.expm1(-livestock.hunted[i]!) })
  );
  opened.colonies.forEach((colony, i) => {
    const { species } = colony;
    const { vitality, eaten, losses } = livestock.colonies[i]!;
    fared(species, species, vitality, { ate: ateOf(eaten), preyed: losses.caught * headCount(colony) });
  });
  opened.plants.forEach(({ species, id }, i) => fared(species, id, flora.vitalities[i]!));
  return { tick: state.tick + 1, fares };
}

/** The hours of a run that are watched, enough that none is missed in the longest beat a tank is carried on by. */
const WATCHED = 3 * DAY;

/** Watches a run from a tank to a tick for the states its last hours opened from. */
export function watchLastHours(from: SimulationState, untilTick: number): { opens: SimulationState[]; observe: (state: SimulationState) => void } {
  const opens: SimulationState[] = [];
  const observe = (state: SimulationState): void => {
    if (state.tick >= untilTick - WATCHED && state.tick < untilTick) opens.push(state);
  };
  observe(from);
  return { opens, observe };
}
