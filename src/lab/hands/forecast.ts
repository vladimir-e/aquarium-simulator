import { DEFAULT_CONFIG, type SimulationState } from '../../index.js';
import { runForward, type Keeper } from '../../keeper/index.js';
import { GAUGE_IDS, readAll, type Reads, type GaugeId } from './gauges.js';

/** How far past an act its consequences are run. */
export const HOURS_AHEAD = 48;

/** Every gauge by the hour, the hour it starts from first. */
export type Forecast = Record<GaugeId, (number | null)[]>;

/** The two days this tank has ahead of it under its keeper, lived through by the engine. */
export function forecast(state: SimulationState, keeper: Keeper): Forecast {
  const hours: Reads[] = [readAll(state)];
  runForward(state, {
    keeper,
    config: DEFAULT_CONFIG,
    untilTick: state.tick + HOURS_AHEAD,
    observe: (tank) => hours.push(readAll(tank)),
  });
  return Object.fromEntries(GAUGE_IDS.map((id) => [id, hours.map((reads) => reads[id])])) as Forecast;
}
