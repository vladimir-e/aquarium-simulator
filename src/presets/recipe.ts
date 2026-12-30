import {
  createSimulation,
  DEFAULT_CONFIG,
  type SimulationConfig,
  type SimulationState,
  type TunableConfig,
} from '../simulation/index.js';
import { runForward, type Keeper, type Mark, type Schedule } from '../keeper/index.js';

/**
 * How a tank came to be, as plain data: what it was bought as, everything done
 * to it since, and who looks after it from here on.
 */
export interface Recipe {
  id: string;
  name: string;
  blurb: string;
  /** The empty tank on day 1: its size, kit, scape, tap and room. */
  tank: Omit<SimulationConfig, 'optics'>;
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
}

/** The recipe's tank, brand new and empty. */
export const emptyTank = ({ tank, rngSeed }: Recipe, { optics }: TunableConfig = DEFAULT_CONFIG): SimulationState =>
  createSimulation({ ...tank, optics }, rngSeed);

/** The tank a recipe grows into, lived hour by hour from an empty one. It is handed over on a clean log. */
export function growPreset(recipe: Recipe, config: TunableConfig = DEFAULT_CONFIG): Grown {
  const { state, history } = runForward(emptyTank(recipe, config), {
    keeper: { schedule: recipe.life },
    config,
    days: recipe.age,
  });
  return { state: { ...state, logs: [] }, refusals: history.refusals };
}
