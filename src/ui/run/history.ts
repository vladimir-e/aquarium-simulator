/**
 * The run on the console: the tank as it stands and the history it was carried
 * through, moved together — a sample an hour, held to a trailing window.
 */

import { createLog, type SimulationState, type TunableConfig } from '../../simulation/index.js';
import { historyOf, joinHistory, lastSamples, runForward, type History, type Keeper } from '../../keeper/index.js';
import type { ReadingId } from '../../readings/index.js';

export const RUN_HISTORY_CAP = 720; // 30 days of hourly samples

export interface Run {
  state: SimulationState;
  history: History;
}

/** The readings a tank always has a figure for. */
export type RecordedId = {
  [Id in ReadingId]: History['readings'][Id] extends number[] ? Id : never;
}[ReadingId];

/** KH as a test kit shows it: free acid past the buffer reads 0. */
export const kitKh = (dkh: number): number => Math.max(0, dkh);

/** A reading's column as the console shows it, in the engine's units. */
export function recorded({ readings }: History, id: RecordedId): number[] {
  return id === 'kh' ? readings.kh.map(kitKh) : readings[id];
}

export const openRun = (state: SimulationState, config: TunableConfig): Run => ({ state, history: historyOf(state, config) });

/** The run after its tank was changed by hand, its last hour read again. */
export function changeRun(run: Run, state: SimulationState, config: TunableConfig): Run {
  if (state === run.state) return run;
  const done = state.logs.slice(run.state.logs.length);
  return { state, history: joinHistory(run.history, historyOf(state, config, done)) };
}

/** The run carried to `untilTick` under a keeper, with what the keeper was refused set into the log where it happened. */
export function carryRun({ state: start, history }: Run, untilTick: number, keeper: Keeper, config: TunableConfig): Run {
  const run = runForward(start, { keeper, config, untilTick, sampleEvery: 1 });
  const refused = run.history.refusals.map(({ tick, message }) => createLog(tick, 'user', 'info', `Keeper could not: ${message}`));
  const added = [...run.state.logs.slice(start.logs.length), ...refused].sort((a, b) => a.tick - b.tick);
  return {
    state: refused.length === 0 ? run.state : { ...run.state, logs: [...start.logs, ...added] },
    history: lastSamples(joinHistory(history, run.history), RUN_HISTORY_CAP),
  };
}
