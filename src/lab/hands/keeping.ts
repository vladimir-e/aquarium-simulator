import { DEFAULT_CONFIG, type SimulationState } from '../../index.js';
import { KEEPER_HOUR, joinHistory, lastDue, runForward, type Chore, type Keeper, type Run, type RunOptions, type ScheduleEntry } from '../../keeper/index.js';
import type { PassedHour } from '../../readings/index.js';
import { DAY } from '../figures.js';
import { faredFrom, watchLastHours, type FaredHour } from '../run/day.js';
import { noDays, tallyInto, type Days } from '../run/days.js';
import { passForward } from '../run/forward.js';
import { hourOf, type LastHour } from '../run/hour.js';
import { SAMPLE_EVERY } from '../run/sampling.js';
import type { HandId, LabTank } from '../terms.js';
import { HANDS } from './index.js';

/** A tank as it goes on from here, and who sees to it. */
export interface Life {
  state: SimulationState;
  keeper: Keeper;
}

export const lifeOf = ({ state, keeper, taken }: Pick<LabTank, 'state' | 'keeper' | 'taken'>): Life => ({
  state,
  keeper: { ...keeper, schedule: keeper.schedule.filter(({ action }) => !taken.includes(action.type)) },
});

/** The chores with something in the tank to act on or not from one week to the next, by the hand that says which. A clean glass and a full tank pass. */
const NEEDS: Partial<Record<Chore['type'], HandId>> = {
  feed: 'feed',
  dose: 'dose',
  rootTab: 'rootTab',
  trimPlants: 'trimPlants',
  thinPlanting: 'removePlant',
  filterClean: 'filterClean',
  mediaSwap: 'mediaSwap',
};

/** Why a chore has nothing in this tank to act on; null where it has. */
export function idle({ type }: Chore, state: SimulationState): string | null {
  const hand = NEEDS[type];
  const start = hand && HANDS[hand].start(state, { schedule: [] });
  return typeof start === 'string' ? start : null;
}

export const busyWith = ({ schedule }: Keeper, state: SimulationState): ScheduleEntry[] => schedule.filter(({ action }) => idle(action, state) === null);

/** Carries a tank on under its keeper, who at each visit leaves alone what has nothing there to act on. */
export function live({ state, keeper }: Life, options: Pick<RunOptions, 'observe' | 'sampleEvery'> & { untilTick: number }, run: (from: SimulationState, options: RunOptions) => Run = runForward): Run {
  const { hour = KEEPER_HOUR } = keeper;
  const toNextVisit = (from: SimulationState): Run => {
    const visit = from.tick + ((hour - (from.tick % DAY) + DAY) % DAY || DAY);
    return run(from, {
      ...options,
      config: DEFAULT_CONFIG,
      keeper: { ...keeper, schedule: busyWith(keeper, from) },
      untilTick: Math.min(options.untilTick, visit),
    });
  };
  let lived = toNextVisit(state);
  while (lived.state.tick < options.untilTick) {
    const next = toNextVisit(lived.state);
    lived = { state: next.state, history: joinHistory(lived.history, next.history) };
  }
  return lived;
}

/** A run with what its last hour and each of its days moved, and how everyone came through its last hours. */
export interface Lived extends Run {
  hour: LastHour;
  days: Days;
  hours: FaredHour[];
}

/** Carries a tank on as the lab records it. */
export function carryOn({ state, keeper }: Life, untilTick: number): Lived {
  const { opens, observe } = watchLastHours(state, untilTick);
  const days = noDays();
  let last: PassedHour;
  const run = live({ state, keeper }, { untilTick, sampleEvery: SAMPLE_EVERY, observe }, (from, options) =>
    passForward(from, options, (passed) => {
      tallyInto(days, passed, options.keeper);
      last = passed;
    })
  );
  const keeperAt = (from: SimulationState): Keeper => ({ ...keeper, schedule: busyWith(keeper, from) });
  return { ...run, hour: hourOf(last!), days, hours: opens.map((from) => faredFrom(from, keeperAt(from))) };
}

/** Hours until a chore next comes round; null for one that never does again. */
export function dueIn(entry: ScheduleEntry, tick: number, hour: number = KEEPER_HOUR): number | null {
  const furthest = 'on' in entry ? entry.on : Math.max(entry.every, (entry.from ?? 1) - tick / DAY + 1);
  for (let ahead = (hour - (tick % DAY) + DAY) % DAY; ahead <= (furthest + 1) * DAY; ahead += DAY) {
    if (lastDue(entry, tick + ahead, hour) === tick + ahead) return ahead;
  }
  return null;
}
