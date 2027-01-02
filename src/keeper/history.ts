import { headCount, type DeviceSet, type LogEntry, type PowerChange, type SimulationState } from '../simulation/index.js';
import { READINGS, READING_IDS, type ReadingId } from '../readings/index.js';
import type { Chore } from './schedule.js';
import { NO_TALLIES, addTallies, tally, type Tallies } from './tallies.js';

/** A chore on the timeline, at the tick the keeper came to it. */
export interface Mark {
  tick: number;
  type: Chore['type'];
  message: string;
  /** What it set on a device, or did to its power, as the tank's log has it. */
  set?: DeviceSet | PowerChange;
}

/** A run as it is read back: a column a reading, sharing its index with `ticks`, oldest first. Plain data. */
export interface History {
  ticks: number[];
  readings: { [Id in ReadingId]: ReturnType<(typeof READINGS)[Id]['read']>[] };
  /** Every species the tank held at a sample, by how many at each; snails and shrimp by their head count. */
  alive: Record<string, number[]>;
  /** The chores that changed the tank. */
  chores: Mark[];
  /** The chores the tank would not take. */
  refusals: Mark[];
  tallies: Tallies;
}

export const emptyHistory = (): History => ({
  ticks: [],
  readings: Object.fromEntries(READING_IDS.map((id) => [id, []])) as unknown as History['readings'],
  alive: {},
  chores: [],
  refusals: [],
  tallies: NO_TALLIES,
});

function countAlive({ fish, plants, colonies }: SimulationState): Map<string, number> {
  const alive = new Map<string, number>();
  for (const { species } of [...fish, ...plants]) alive.set(species, (alive.get(species) ?? 0) + 1);
  for (const colony of colonies) alive.set(colony.species, Math.round(headCount(colony)));
  return alive;
}

/** Reads the tank into `history` as its latest sample. */
export function sampleInto(history: History, state: SimulationState): void {
  const alive = countAlive(state);
  for (const species of alive.keys()) history.alive[species] ??= history.ticks.map(() => 0);
  for (const [species, counts] of Object.entries(history.alive)) counts.push(alive.get(species) ?? 0);
  for (const id of READING_IDS) (history.readings[id] as (number | null)[]).push(READINGS[id].read(state));
  history.ticks.push(state.tick);
}

/**
 * The tank read once, as it stands, with what was done to it `since` tallied:
 * the tank `before` that, and the lines it wrote. Joined to a run's history it
 * opens it, or reads its last hour again.
 */
export function historyOf(
  state: SimulationState,
  since: { before: SimulationState; logs: readonly LogEntry[] } = { before: state, logs: [] }
): History {
  const history = { ...emptyHistory(), tallies: tally(since.before, state, since.logs) };
  sampleInto(history, state);
  return history;
}

/** The species there was one of at any sample. */
const everAlive = (alive: History['alive']): History['alive'] =>
  Object.fromEntries(Object.entries(alive).filter(([, counts]) => counts.some((count) => count > 0)));

/**
 * Two histories of one tank, back to back, as the history of the one run. The
 * tick they meet at, where both sampled it, reads as the later has it. Throws
 * where the later starts before the earlier ends.
 */
export function joinHistory(earlier: History, later: History): History {
  const [end, start] = [earlier.ticks[earlier.ticks.length - 1], later.ticks[0]];
  if (end !== undefined && start !== undefined && end > start) {
    throw new RangeError(`joinHistory: histories join back to back, got one that ends at tick ${end} and one that starts at ${start}`);
  }
  const kept = earlier.ticks.length - (end !== undefined && end === start ? 1 : 0);
  const species = new Set([...Object.keys(earlier.alive), ...Object.keys(later.alive)]);
  const none = (length: number): number[] => Array.from({ length }, () => 0);
  return {
    ticks: [...earlier.ticks.slice(0, kept), ...later.ticks],
    readings: Object.fromEntries(
      READING_IDS.map((id) => [id, [...earlier.readings[id].slice(0, kept), ...later.readings[id]]])
    ) as History['readings'],
    alive: everAlive(
      Object.fromEntries(
        [...species].map((name) => [
          name,
          [...(earlier.alive[name]?.slice(0, kept) ?? none(kept)), ...(later.alive[name] ?? none(later.ticks.length))],
        ])
      )
    ),
    chores: [...earlier.chores, ...later.chores],
    refusals: [...earlier.refusals, ...later.refusals],
    tallies: addTallies(earlier.tallies, later.tallies),
  };
}

/** The last `samples` of a history and what the keeper did from the first of them on. Its tallies stay the whole run's. */
export function lastSamples(history: History, samples: number): History {
  const start = history.ticks.length - samples;
  if (start <= 0) return history;
  const from = history.ticks[start]!;
  const cut = (columns: object): object => Object.fromEntries(Object.entries(columns).map(([key, column]) => [key, column.slice(start)]));
  const since = (marks: Mark[]): Mark[] => marks.filter(({ tick }) => tick >= from);
  return {
    ...history,
    ticks: history.ticks.slice(start),
    readings: cut(history.readings) as History['readings'],
    alive: everAlive(cut(history.alive) as History['alive']),
    chores: since(history.chores),
    refusals: since(history.refusals),
  };
}
