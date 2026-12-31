import { DEFAULT_CONFIG, runHour, type SimulationState, type VitalityResult } from '../../index.js';
import { openKeeper, type Keeper } from '../../keeper/index.js';
import type { Species } from '../draw/catalogue.js';
import { DAY } from '../figures.js';

/** What an hour did to one animal, one plant or a whole colony, in points of condition, and where it left it. */
export interface Fare {
  condition: number;
  /** What it lost, by the engine's names for what took it. */
  costs: Record<string, number>;
  /** What its surroundings and its reserve gave back. */
  earned: number;
}

/** An hour as everyone who lives in a tank came out of it. */
export interface FaredHour {
  /** The tick it ended at. */
  tick: number;
  /** By species, and within one by id; a colony, which has none, goes by its species. */
  fares: Partial<Record<Species, Record<string, Fare>>>;
}

export const lastDay = (hours: readonly FaredHour[]): FaredHour[] => hours.slice(-DAY);

const fareOf = ({ newCondition, breakdown: { stressors, benefitRate, healed } }: VitalityResult): Fare => ({
  condition: newCondition,
  costs: Object.fromEntries(stressors.filter(({ amount }) => amount > 0).map(({ key, amount }) => [key, amount])),
  earned: benefitRate + healed,
});

/** The hour that opens from a tank, its keeper seeing to it first. */
export function faredFrom(state: SimulationState, keeper: Keeper): FaredHour {
  const opened = openKeeper(state, keeper, DEFAULT_CONFIG)(state);
  const { livestock, flora } = runHour(opened, DEFAULT_CONFIG);
  const fares: FaredHour['fares'] = {};
  const fared = (species: Species, id: string, result: VitalityResult): void => {
    (fares[species] ??= {})[id] = fareOf(result);
  };
  opened.fish.forEach(({ species, id }, i) => fared(species, id, livestock.vitalities[i]!));
  opened.colonies.forEach(({ species }, i) => fared(species, species, livestock.colonies[i]!.vitality));
  opened.plants.forEach(({ species, id }, i) => fared(species, id, flora.vitalities[i]!));
  return { tick: state.tick + 1, fares };
}

/** Watches a run from a tank to a tick for the states its last day of hours opened from. */
export function watchLastDay(from: SimulationState, untilTick: number): { opens: SimulationState[]; observe: (state: SimulationState) => void } {
  const opens: SimulationState[] = [];
  const observe = (state: SimulationState): void => {
    if (state.tick >= untilTick - DAY && state.tick < untilTick) opens.push(state);
  };
  observe(from);
  return { opens, observe };
}
