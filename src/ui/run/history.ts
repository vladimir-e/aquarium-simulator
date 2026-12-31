/**
 * The run on the console: the tank as it stands and the history it was carried
 * through, moved together — a sample an hour, held to a trailing window.
 */

import { createLog, kitDkh, settlePassiveResources, type SimulationState, type TunableConfig } from '../../simulation/index.js';
import { historyOf, joinHistory, lastSamples, runForward, type History, type Keeper, type Run } from '../../keeper/index.js';
import { BLOOM_READING, READINGS, type Reading, type ReadingId } from '../../readings/index.js';

export const RUN_HISTORY_CAP = 720; // 30 days of hourly samples

/** The reading behind each figure the console names in its own words. */
export const RECORDED = {
  temperature: 'temp',
  ph: 'ph',
  kh: 'kh',
  gh: 'gh',
  level: 'level',
  ammonia: 'tan',
  nitrite: 'no2',
  nitrate: 'no3',
  phosphate: 'po4',
  potassium: 'k',
  iron: 'fe',
  oxygen: 'o2',
  co2: 'co2',
  food: 'food',
  waste: 'waste',
  bodies: 'bodies',
  ...BLOOM_READING,
} as const satisfies Record<string, ReadingId>;

const shown = (id: ReadingId, value: number | null): number | null => (id === 'kh' && value !== null ? kitDkh(value) : value);

/** A reading as the console shows it, in the engine's units: KH as a test kit has it, null where the tank has nothing to read it off. */
export function readNow(id: ReadingId, state: SimulationState, config: TunableConfig): number | null {
  const { read }: Reading = READINGS[id];
  return shown(id, read(state, config));
}

/** The same over a history: the reading's column. */
export const recorded = ({ readings }: History, id: ReadingId): (number | null)[] => readings[id].map((value) => shown(id, value));

export const openRun = (state: SimulationState, config: TunableConfig): Run => ({ state, history: historyOf(state, config) });

/** The run after its tank was changed by hand, its last hour read again. */
export function changeRun(run: Run, state: SimulationState, config: TunableConfig): Run {
  if (state === run.state) return run;
  const done = state.logs.slice(run.state.logs.length);
  return { state, history: joinHistory(run.history, historyOf(state, config, done)) };
}

/** The run after its tunables were changed: the passive readings settled, and its last hour read again under them. */
export function retuneRun({ state, history }: Run, config: TunableConfig): Run {
  const settled = settlePassiveResources(state, config.optics);
  return { state: settled, history: joinHistory(history, historyOf(settled, config)) };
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
