import { tick, type SimulationState, type TunableConfig } from '../simulation/index.js';
import { doChore, isRoutine, switchOn } from './chores.js';
import { sampler, type History } from './history.js';
import { HOURS_PER_DAY, isDue, type Chore, type Keeper } from './schedule.js';

export type RunLength = { days: number; untilTick?: never } | { untilTick: number; days?: never };

export type RunOptions = RunLength & {
  keeper: Keeper;
  config: TunableConfig;
  /** Called with the tank every hour of the run leaves, the one it starts from left out. */
  observe?: (state: SimulationState) => void;
  /** Ticks to sample beside the daily ones. */
  sampleAt?: Iterable<number>;
};

export interface Refusal {
  tick: number;
  type: Chore['type'];
  message: string;
}

export interface Run {
  state: SimulationState;
  history: History;
  refusals: Refusal[];
}

/**
 * Carries a tank forward under a keeper. Chores are timed off the tank's own
 * clock, so a run in two halves lives the same life as one straight through.
 */
export function runForward(start: SimulationState, options: RunOptions): Run {
  const { keeper, config, observe } = options;
  const end = options.days === undefined ? options.untilTick : start.tick + options.days * HOURS_PER_DAY;
  const sample = sampler(options.sampleAt);
  const history: History = [];
  const refusals: Refusal[] = [];

  let state = start;
  while (state.tick < end) {
    for (const entry of keeper.schedule) {
      const { action } = entry;
      if (action.type === 'switchOff' && action.hours !== undefined && isDue(entry, state.tick - action.hours)) {
        state = switchOn(state, action.device);
      }
      if (!isDue(entry, state.tick)) continue;
      const result = doChore(state, action, config);
      if (result.state === state && !isRoutine(action)) {
        refusals.push({ tick: state.tick, type: action.type, message: result.message });
      }
      state = result.state;
    }
    state = tick(state, config);
    observe?.(state);
    sample(history, state);
  }
  return { state, history, refusals };
}
