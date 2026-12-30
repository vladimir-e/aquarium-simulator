import { tick, type SimulationState, type TunableConfig } from '../simulation/index.js';
import { doChore, switchOn } from './chores.js';
import { emptyHistory, sampleInto, type History } from './history.js';
import { HOURS_PER_DAY, KEEPER_HOUR, isDue, isOut, isOutage, switchedDevices, type Keeper } from './schedule.js';
import { tally } from './tallies.js';

/** Mid-afternoon, lights on — when a keeper reaches for the test kit, before the day's chores. */
export const SAMPLE_HOUR = 14;

export type RunLength = { days: number; untilTick?: never } | { untilTick: number; days?: never };

export type RunOptions = RunLength & {
  keeper: Keeper;
  config: TunableConfig;
  /** Called with the tank every hour of the run leaves, the one it starts from left out. */
  observe?: (state: SimulationState) => void;
  /** Hours between the samples the history takes, whole and 1 or more; once a day when left out. `SAMPLE_HOUR` is always among them where the day divides evenly. */
  sampleEvery?: number;
  /** Ticks to sample beside those, the one the run starts from left out. */
  sampleAt?: Iterable<number>;
};

export interface Run {
  state: SimulationState;
  history: History;
}

/**
 * Carries a tank forward under a keeper. Chores are timed off the tank's own
 * clock, so a run in two halves lives the same life as one straight through.
 *
 * A device off at the start with no outage in the schedule to account for it is
 * one the tank does not run: switching it off is refused and nothing switches
 * it on.
 */
export function runForward(start: SimulationState, options: RunOptions): Run {
  const { keeper, config, observe, sampleEvery = HOURS_PER_DAY } = options;
  const { hour = KEEPER_HOUR } = keeper;
  if (!Number.isInteger(hour) || hour < 0 || hour >= HOURS_PER_DAY) {
    throw new RangeError(`runForward: a keeper's hour is a whole one from 0 to 23, got ${hour}`);
  }
  if (!Number.isInteger(sampleEvery) || sampleEvery < 1) {
    throw new RangeError(`runForward: samples come every so many whole hours, 1 or more, got ${sampleEvery}`);
  }
  for (const entry of keeper.schedule) {
    if ('every' in entry && (!Number.isInteger(entry.every) || entry.every < 1)) {
      throw new RangeError(`runForward: a ${entry.action.type} comes round every so many whole days, 1 or more, got ${entry.every}`);
    }
  }
  const end = options.days === undefined ? options.untilTick : start.tick + options.days * HOURS_PER_DAY;
  const asked = new Set(options.sampleAt);
  const history = emptyHistory();

  const outages = switchedDevices(keeper).filter(
    (device) => start.equipment[device].enabled || isOut(keeper, device, start.tick - 1, hour)
  );

  let state = start;
  while (state.tick < end) {
    for (const device of outages) {
      if (!state.equipment[device].enabled && !isOut(keeper, device, state.tick, hour)) state = switchOn(state, device, config);
    }
    for (const entry of keeper.schedule) {
      if (!isDue(entry, state.tick, hour)) continue;
      const { action } = entry;
      const result = doChore(state, action, config);
      const alreadyOut =
        action.type === 'switchOff' && outages.includes(action.device) && !state.equipment[action.device].enabled && isOutage(action.hours);
      const mark = { tick: state.tick, type: action.type, message: result.message };
      if (result.state !== state) history.chores.push(mark);
      else if (result.refused && !alreadyOut) history.refusals.push(mark);
      state = result.state;
    }
    state = tick(state, config);
    observe?.(state);
    if (state.tick % sampleEvery === SAMPLE_HOUR % sampleEvery || asked.has(state.tick)) sampleInto(history, state, config);
  }
  history.tallies = tally(state.logs.slice(start.logs.length), state.tick - start.tick);
  return { state, history };
}
