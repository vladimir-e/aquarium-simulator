import { GAUGE_IDS, readAll, type GaugeId, type Reads } from '../bands/gauges.js';
import { live, type Life } from './keeping.js';

/** How far past an act its consequences are run. */
export const HOURS_AHEAD = 48;

/** Every gauge by the hour, the hour it starts from first. */
export type Forecast = Record<GaugeId, (number | null)[]>;

/** The two days this tank has ahead of it, lived through by the engine. */
export function forecast(life: Life): Forecast {
  const hours: Reads[] = [readAll(life.state)];
  live(life, { untilTick: life.state.tick + HOURS_AHEAD, observe: (tank) => hours.push(readAll(tank)) });
  return Object.fromEntries(GAUGE_IDS.map((id) => [id, hours.map((reads) => reads[id])])) as Forecast;
}
