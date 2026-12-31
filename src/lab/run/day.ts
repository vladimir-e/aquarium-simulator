import { DEFAULT_CONFIG, runHour, type SimulationState, type VitalityResult } from '../../index.js';
import { openKeeper, type Keeper } from '../../keeper/index.js';
import type { Species } from '../draw/catalogue.js';
import { DAY } from '../figures.js';

/** How the worst off of one species came out of an hour, and what the hour did to it, in points of condition. */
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
  fares: Partial<Record<Species, Fare>>;
}

/** The last day of them, and the hour before it: what it began from. */
const KEPT_HOURS = DAY + 1;

export const lastDay = (hours: readonly FaredHour[]): FaredHour[] => hours.slice(-KEPT_HOURS);

/** The hour that opens from a tank, its keeper seeing to it first. */
export function faredFrom(state: SimulationState, keeper: Keeper): FaredHour {
  const opened = openKeeper(state, keeper, DEFAULT_CONFIG)(state);
  const { livestock, flora } = runHour(opened, DEFAULT_CONFIG);
  const all: [Species, VitalityResult][] = [
    ...opened.fish.map(({ species }, i): [Species, VitalityResult] => [species, livestock.vitalities[i]!]),
    ...opened.colonies.map(({ species }, i): [Species, VitalityResult] => [species, livestock.colonies[i]!.vitality]),
    ...opened.plants.map(({ species }, i): [Species, VitalityResult] => [species, flora.vitalities[i]!]),
  ];
  const worst = new Map<Species, VitalityResult>();
  for (const [species, result] of all) if (result.newCondition < (worst.get(species)?.newCondition ?? Infinity)) worst.set(species, result);
  const fares = [...worst].map(([species, { newCondition, breakdown }]): [Species, Fare] => [
    species,
    {
      condition: newCondition,
      costs: Object.fromEntries(breakdown.stressors.filter(({ amount }) => amount > 0).map(({ key, amount }) => [key, amount])),
      earned: breakdown.benefitRate + breakdown.healed,
    },
  ]);
  return { tick: state.tick + 1, fares: Object.fromEntries(fares) };
}

/** Watches a run from a tank to a tick for the states its last day of hours opened from. */
export function watchLastDay(from: SimulationState, untilTick: number): { opens: SimulationState[]; observe: (state: SimulationState) => void } {
  const opens: SimulationState[] = [];
  const observe = (state: SimulationState): void => {
    if (state.tick >= untilTick - KEPT_HOURS && state.tick < untilTick) opens.push(state);
  };
  observe(from);
  return { opens, observe };
}
