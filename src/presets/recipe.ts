import { createSimulation, type SimulationConfig, type SimulationState } from '../simulation/index.js';
import { runForward, type DatedFault, type Keeper, type Mark, type Schedule } from '../keeper/index.js';

/**
 * How a tank came to be, as plain data: what it was bought as, everything done
 * to it since, and who looks after it from here on.
 */
export interface Recipe {
  id: string;
  name: string;
  blurb: string;
  /** The empty tank on day 1: its size, kit, scape, tap and room. */
  tank: SimulationConfig;
  /** Everything done to it from day 1 to its age: planted, cycled, stocked and kept. */
  life: Schedule;
  /** Days the life runs before the tank is handed over. */
  age: number;
  /** What keeping this tank means to whoever opens it, its days the tank's own like the life's. */
  keeper: Keeper;
  rngSeed: number;
}

export interface Grown {
  state: SimulationState;
  /** The chores of its life the tank would not take. */
  refusals: Mark[];
  /** What its life asked of a stock past its bound: none, in a sound engine. */
  faults: DatedFault[];
}

/** The recipe's tank, brand new and empty. */
export const emptyTank = ({ tank, rngSeed }: Recipe): SimulationState =>
  createSimulation(tank, rngSeed);

/** The tank a recipe grows into, lived hour by hour from an empty one. It is handed over on a clean log. */
export function growPreset(recipe: Recipe): Grown {
  const { state, history, faults } = runForward(emptyTank(recipe), {
    keeper: { schedule: recipe.life },
    days: recipe.age,
  });
  return { state: { ...state, logs: [] }, refusals: history.refusals, faults };
}
