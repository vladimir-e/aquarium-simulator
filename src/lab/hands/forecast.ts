import type { Species } from '../draw/catalogue.js';
import { GAUGE_IDS, readAll, type GaugeId, type Reads } from '../bands/gauges.js';
import type { SimulationState } from '../../index.js';
import { live, type Life } from './keeping.js';

/** How far past an act its consequences are run. */
export const HOURS_AHEAD = 48;

export type Hours = readonly (number | null)[];

/** Every gauge by the hour, the hour it starts from first, and the weakest condition of each species. */
export type Forecast = Record<GaugeId, Hours> & { weakest: Partial<Record<Species, Hours>> };

function weakestIn({ fish, colonies, plants }: SimulationState): Partial<Record<Species, number>> {
  const least: Partial<Record<Species, number>> = {};
  const count = (species: Species, condition: number): void => {
    least[species] = Math.min(least[species] ?? condition, condition);
  };
  for (const { species, health } of fish) count(species, health);
  for (const { species, condition } of [...colonies, ...plants]) count(species, condition);
  return least;
}

/** The two days this tank has ahead of it, lived through by the engine. */
export function forecast(life: Life): Forecast {
  const hours: Reads[] = [readAll(life.state)];
  const lived = [weakestIn(life.state)];
  live(life, {
    untilTick: life.state.tick + HOURS_AHEAD,
    observe: (tank) => {
      hours.push(readAll(tank));
      lived.push(weakestIn(tank));
    },
  });
  const species = [...new Set(lived.flatMap((least) => Object.keys(least)))] as Species[];
  return {
    ...(Object.fromEntries(GAUGE_IDS.map((id) => [id, hours.map((reads) => reads[id])])) as unknown as Record<GaugeId, Hours>),
    weakest: Object.fromEntries(species.map((each) => [each, lived.map((least) => least[each] ?? null)])),
  };
}
