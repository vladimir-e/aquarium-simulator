import { passHour, type BeforeHour, type PassedHour } from '../readings/index.js';
import { HOURS_PER_DAY, andThen, unmoved, type ActionResult, type DeviceSet, type Fault, type LogEntry, type PowerChange, type SimulationState } from '../simulation/index.js';
import { doChore } from './chores.js';
import { emptyHistory, sampleInto, type History, type Mark } from './history.js';
import { KEEPER_HOUR, isDue, type Chore, type Keeper } from './schedule.js';
import { tally } from './tallies.js';

/** Mid-afternoon, lights on — when a keeper reaches for the test kit, before the day's chores. */
export const SAMPLE_HOUR = 14;

/** An hour of a run, and what each chore done ahead of it moved, in the order they were done. One refused or idle did nothing, and is not among them. */
export interface TendedHour extends PassedHour {
  chores: readonly { type: Chore['type']; transfers: ActionResult['transfers'] }[];
}

export type RunLength = { days: number; untilTick?: never } | { untilTick: number; days?: never };

export type RunOptions = RunLength & {
  keeper: Keeper;
  /** Called with every hour of the run as it passes: the tank before and after it, what moved, the lines written, and the chores done ahead of it. */
  observe?: (hour: TendedHour) => void;
  /** Hours between the samples the history takes, whole and 1 or more; once a day when left out. `SAMPLE_HOUR` is always among them where the day divides evenly. */
  sampleEvery?: number;
  /** Ticks to sample beside those, the one the run starts from left out. */
  sampleAt?: Iterable<number>;
};

/** What a chore or the hour it was done before asked of a stock past its bound, and the tick that hour ended on. */
export type DatedFault = Fault & { tick: number };

export interface Run {
  state: SimulationState;
  history: History;
  /** Every fault of the run, none in a sound one. */
  faults: DatedFault[];
}

/** What a line of the log says was done to a device. */
function deviceChange(entry: LogEntry): DeviceSet | PowerChange | undefined {
  switch (entry.event) {
    case 'device-set':
      return { event: entry.event, device: entry.device, changes: entry.changes } as DeviceSet;
    case 'power-cut':
      return { event: entry.event, device: entry.device, until: entry.until };
    case 'power-restored':
      return { event: entry.event, device: entry.device };
  }
  return undefined;
}

/** A keeper at work: what they do to a tank before each hour runs and what it moves, each chore but an idle one told to `onChore` with what came of it. */
export function openKeeper(
  keeper: Keeper,
  onChore: (mark: Mark, result: ActionResult) => void = (): void => {}
): BeforeHour {
  const { hour = KEEPER_HOUR } = keeper;
  if (!Number.isInteger(hour) || hour < 0 || hour >= HOURS_PER_DAY) {
    throw new RangeError(`keeper: a keeper's hour is a whole one from 0 to 23, got ${hour}`);
  }
  for (const entry of keeper.schedule) {
    if ('every' in entry && (!Number.isInteger(entry.every) || entry.every < 1)) {
      throw new RangeError(`keeper: a ${entry.action.type} comes round every so many whole days, 1 or more, got ${entry.every}`);
    }
  }
  return (found) => {
    let tended = unmoved(found);
    for (const entry of keeper.schedule) {
      const { state } = tended;
      if (!isDue(entry, state.tick, hour)) continue;
      const { action } = entry;
      const result = doChore(state, action);
      const set = result.logs.map(deviceChange).find((change) => change !== undefined);
      const mark: Mark = { tick: state.tick, type: action.type, message: result.message, ...(set && { set }) };
      if (result.outcome !== 'idle') onChore(mark, result);
      tended = andThen(tended, () => result);
    }
    return tended;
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
  const faults: DatedFault[] = [];
  const written: LogEntry[] = [];
  let chores: TendedHour['chores'] = [];
  const tend = openKeeper(keeper, (mark, { outcome, transfers }) => {
    if (outcome === 'refused') {
      history.refusals.push(mark);
      return;
    }
    history.chores.push(mark);
    chores = [...chores, { type: mark.type, transfers }];
  });

  let state = start;
  while (state.tick < end) {
    chores = [];
    const hour = passHour(state, tend);
    state = hour.after;
    faults.push(...hour.faults.map((fault) => ({ ...fault, tick: state.tick })));
    written.push(...hour.logs);
    observe?.({ ...hour, chores });
    if (state.tick % sampleEvery === SAMPLE_HOUR % sampleEvery || asked.has(state.tick)) sampleInto(history, state);
  }
  history.tallies = tally(start, state, written);
  return { state, history, faults };
}
