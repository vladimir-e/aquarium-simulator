import { passHour, type PassedHour } from '../readings/index.js';
import { HOURS_PER_DAY, type DeviceSet, type LogEntry, type SimulationState } from '../simulation/index.js';
import { doChore, switchOn } from './chores.js';
import { emptyHistory, sampleInto, type History, type Mark } from './history.js';
import { KEEPER_HOUR, isDue, isOut, switchedDevices, type Device, type Keeper } from './schedule.js';
import { tally } from './tallies.js';

/** Mid-afternoon, lights on — when a keeper reaches for the test kit, before the day's chores. */
export const SAMPLE_HOUR = 14;

export type RunLength = { days: number; untilTick?: never } | { untilTick: number; days?: never };

export type RunOptions = RunLength & {
  keeper: Keeper;
  /** Called with every hour of the run as it passes: the tank before and after it, and what moved. */
  observe?: (hour: PassedHour) => void;
  /** Hours between the samples the history takes, whole and 1 or more; once a day when left out. `SAMPLE_HOUR` is always among them where the day divides evenly. */
  sampleEvery?: number;
  /** Ticks to sample beside those, the one the run starts from left out. */
  sampleAt?: Iterable<number>;
};

export interface Run {
  state: SimulationState;
  history: History;
}

const isSwitchOf = (device: Device, entry: LogEntry): boolean =>
  entry.event === 'device-set' && entry.device === device && entry.changes.some(({ setting }) => setting === 'enabled');

/** The tick a device was last switched at, by whoever did it, as far back as the tank's log goes. */
const lastSwitched = ({ logs }: SimulationState, device: Device): number | undefined =>
  logs.filter((entry) => isSwitchOf(device, entry)).at(-1)?.tick;

/**
 * A keeper taking on a tank as it stands at `start`: what they do to it before
 * each hour runs, each chore told to `onChore` with whether it was refused.
 *
 * They bring back the devices their own outages switched off, which the tank's
 * log tells; one off since before its log begins is theirs if the schedule has
 * it out as they start. An outage on a device off for any other reason is a
 * mistake in the schedule: it is told as refused, and ends without switching it on.
 */
export function openKeeper(
  start: SimulationState,
  keeper: Keeper,
  onChore: (mark: Mark, refused: boolean) => void = (): void => {}
): (state: SimulationState) => SimulationState {
  const { hour = KEEPER_HOUR } = keeper;
  if (!Number.isInteger(hour) || hour < 0 || hour >= HOURS_PER_DAY) {
    throw new RangeError(`keeper: a keeper's hour is a whole one from 0 to 23, got ${hour}`);
  }
  for (const entry of keeper.schedule) {
    if ('every' in entry && (!Number.isInteger(entry.every) || entry.every < 1)) {
      throw new RangeError(`keeper: a ${entry.action.type} comes round every so many whole days, 1 or more, got ${entry.every}`);
    }
  }
  const devices = switchedDevices(keeper);
  const outAtStart = new Set(devices.filter((device) => !start.equipment[device].enabled && isOut(keeper, device, start.tick - 1, hour)));

  const isOurs = (state: SimulationState, device: Device): boolean => {
    const since = lastSwitched(state, device);
    return since === undefined ? outAtStart.has(device) : isOut(keeper, device, since, hour, since);
  };

  return (found) => {
    let state = found;
    for (const device of devices) {
      if (state.equipment[device].enabled || !isOurs(state, device)) continue;
      if (!isOut(keeper, device, state.tick, hour, lastSwitched(state, device))) state = switchOn(state, device);
    }
    for (const entry of keeper.schedule) {
      if (!isDue(entry, state.tick, hour)) continue;
      const { action } = entry;
      const result = doChore(state, action);
      const isMistaken = action.type === 'switchOff' && result.outcome === 'idle' && !isOurs(state, action.device);
      const set = result.state.logs.slice(state.logs.length).find((entry) => entry.event === 'device-set');
      const mark: Mark = {
        tick: state.tick,
        type: action.type,
        message: result.message,
        ...(set && { set: { event: set.event, device: set.device, changes: set.changes } as DeviceSet }),
      };
      if (result.outcome === 'done') onChore(mark, false);
      else if (result.outcome === 'refused' || isMistaken) onChore(mark, true);
      state = result.state;
    }
    return state;
  };
}

/**
 * Carries a tank forward under a keeper. Chores are timed off the tank's own
 * clock, so a run in two halves lives the same life as one straight through.
 */
export function runForward(start: SimulationState, options: RunOptions): Run {
  const { keeper, observe, sampleEvery = HOURS_PER_DAY } = options;
  if (!Number.isInteger(sampleEvery) || sampleEvery < 1) {
    throw new RangeError(`runForward: samples come every so many whole hours, 1 or more, got ${sampleEvery}`);
  }
  const end = options.days === undefined ? options.untilTick : start.tick + options.days * HOURS_PER_DAY;
  const asked = new Set(options.sampleAt);
  const history = emptyHistory();
  const tend = openKeeper(start, keeper, (mark, refused) => {
    (refused ? history.refusals : history.chores).push(mark);
  });

  let state = start;
  while (state.tick < end) {
    const hour = passHour(state, tend);
    state = hour.after;
    observe?.(hour);
    if (state.tick % sampleEvery === SAMPLE_HOUR % sampleEvery || asked.has(state.tick)) sampleInto(history, state);
  }
  history.tallies = tally(state.logs.slice(start.logs.length), state.tick - start.tick);
  return { state, history };
}
