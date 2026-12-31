import { DEFAULT_CONFIG, type SimulationState } from '../../index.js';
import { KEEPER_HOUR, joinHistory, lastDue, runForward, type Chore, type Keeper, type Run, type RunOptions, type ScheduleEntry } from '../../keeper/index.js';
import { hourFrom, type LastHour } from '../tank/hour.js';
import { SAMPLE_EVERY } from '../tank/sampling.js';
import type { HandId, LabTank } from '../terms.js';
import { HANDS } from './index.js';

const DAY = 24;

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
export function live({ state, keeper }: Life, options: Pick<RunOptions, 'observe' | 'sampleEvery'> & { untilTick: number }): Run {
  const { hour = KEEPER_HOUR } = keeper;
  const toNextVisit = (from: SimulationState): Run => {
    const visit = from.tick + ((hour - (from.tick % DAY) + DAY) % DAY || DAY);
    return runForward(from, {
      ...options,
      config: DEFAULT_CONFIG,
      keeper: { ...keeper, schedule: busyWith(keeper, from) },
      untilTick: Math.min(options.untilTick, visit),
    });
  };
  let run = toNextVisit(state);
  while (run.state.tick < options.untilTick) {
    const next = toNextVisit(run.state);
    run = { state: next.state, history: joinHistory(run.history, next.history) };
  }
  return run;
}

/** A run with what its last hour moved. */
export interface Lived extends Run {
  hour: LastHour;
}

/** Carries a tank on as the lab records it, its last hour opened up. */
export function carryOn(life: Life, untilTick: number): Lived {
  let before = life.state;
  const run = live(life, {
    untilTick,
    sampleEvery: SAMPLE_EVERY,
    observe: (state) => {
      if (state.tick === untilTick - 1) before = state;
    },
  });
  return { ...run, hour: hourFrom(before, { ...life.keeper, schedule: busyWith(life.keeper, before) }) };
}

/** Hours until a chore next comes round; null for one that never does again. */
export function dueIn(entry: ScheduleEntry, tick: number, hour: number = KEEPER_HOUR): number | null {
  const furthest = 'on' in entry ? entry.on : Math.max(entry.every, (entry.from ?? 1) - tick / DAY + 1);
  for (let ahead = (hour - (tick % DAY) + DAY) % DAY; ahead <= (furthest + 1) * DAY; ahead += DAY) {
    if (lastDue(entry, tick + ahead, hour) === tick + ahead) return ahead;
  }
  return null;
}
