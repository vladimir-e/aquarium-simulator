import type { Species } from '../draw/catalogue.js';
import { GAUGE_IDS, readAll, reserveIn, type GaugeId } from '../bands/gauges.js';
import type { SimulationState } from '../../index.js';
import { live, type Life } from './keeping.js';

/** How far past an act its consequences are run. */
export const HOURS_AHEAD = 48;

export type Hours = readonly (number | null)[];

type BySpecies<T> = Partial<Record<Species, T>>;

/** Every gauge by the hour, the hour it starts from first, and of each species its weakest condition and the lowest reserve of its animals. */
export type Forecast = Record<GaugeId, Hours> & { weakest: BySpecies<Hours>; fed: BySpecies<Hours> };

function leastOf(each: readonly { species: Species; value: number }[]): BySpecies<number> {
  const least: BySpecies<number> = {};
  for (const { species, value } of each) least[species] = Math.min(least[species] ?? value, value);
  return least;
}

const weakestIn = ({ fish, colonies, plants }: SimulationState): BySpecies<number> =>
  leastOf([...fish.map(({ species, health }) => ({ species, value: health })), ...[...colonies, ...plants].map(({ species, condition }) => ({ species, value: condition }))]);

const fedIn = ({ fish, colonies }: SimulationState): BySpecies<number> => leastOf([...fish, ...colonies].map((one) => ({ species: one.species, value: reserveIn(one) })));

const byHour = (lived: readonly BySpecies<number>[]): BySpecies<Hours> =>
  Object.fromEntries([...new Set(lived.flatMap((least) => Object.keys(least) as Species[]))].map((species) => [species, lived.map((least) => least[species] ?? null)]));

/** The two days this tank has ahead of it, lived through by the engine. */
export function forecast(life: Life): Forecast {
  const lived = [life.state];
  live(life, { untilTick: life.state.tick + HOURS_AHEAD, observe: (tank) => void lived.push(tank) });
  const reads = lived.map(readAll);
  return {
    ...(Object.fromEntries(GAUGE_IDS.map((id) => [id, reads.map((hour) => hour[id])])) as unknown as Record<GaugeId, Hours>),
    weakest: byHour(lived.map(weakestIn)),
    fed: byHour(lived.map(fedIn)),
  };
}
