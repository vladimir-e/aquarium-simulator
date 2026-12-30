import type { LogEntry, SimulationState } from '../../simulation/index.js';
import type { TunableConfig } from '../../simulation/config/index.js';
import { isByHand } from '../review/category.js';
import { projectNitritePeak, type CycleProjection, type HourAhead } from '../run';
import { TICKS_PER_DAY } from '../utils/clock.js';

interface Projected {
  tick: number;
  config: TunableConfig;
  /** What last changed the tank, by hand or in its stock, or its first line where nothing has: another entry is a tank changed, or another tank. */
  change: LogEntry | undefined;
  peak: CycleProjection | null;
}

let held: Projected | null = null;

const STOCK_EVENTS = new Set<LogEntry['event']>(['fish-died', 'colony-died', 'fry-born', 'eggs-hatched']);

function lastChange(logs: readonly LogEntry[]): LogEntry | undefined {
  for (let i = logs.length - 1; i >= 0; i--) if (isByHand(logs[i]) || STOCK_EVENTS.has(logs[i].event)) return logs[i];
  return logs[0];
}

/**
 * Where nitrite is headed, counted from this hour. The projection runs months
 * of the cycle, far too slow to take every tick, so one stands for a day, or
 * until its peak is reached, the tank or its tunables are changed, or an animal
 * dies or is born.
 */
export function nitritePeak(state: SimulationState, config: TunableConfig, ahead: HourAhead): CycleProjection | null {
  const change = lastChange(state.logs);
  const stands =
    held !== null &&
    held.config === config &&
    held.change === change &&
    state.tick >= held.tick &&
    state.tick < held.tick + Math.min(TICKS_PER_DAY, held.peak?.hours ?? Infinity);
  const { tick, peak } = stands ? held! : (held = { tick: state.tick, config, change, peak: projectNitritePeak(state, config, ahead) });
  return peak && { ...peak, hours: peak.hours - (state.tick - tick) };
}
