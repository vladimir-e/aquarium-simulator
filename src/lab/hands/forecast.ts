import type { SimulationState } from '../../index.js';
import { GAUGE_IDS, readAll, reserveIn, type GaugeId } from '../bands/gauges.js';
import type { Species } from '../draw/catalogue.js';
import { live, type Life } from './keeping.js';

/** How far past an act its consequences are run. */
export const HOURS_AHEAD = 48;

export type Hours = readonly (number | null)[];

/** One fish, one plant or a whole colony, by the hour: null once it is dead, and for the reserve of a plant. */
export interface Lived {
  species: Species;
  condition: Hours;
  reserve: Hours;
}

/** Every gauge by the hour, the hour it starts from first, and everyone who lived through any of them, a colony by its species. A plant the keeper pulled on the way is not among them: it has not died. */
export type Forecast = Record<GaugeId, Hours> & { lives: Record<string, Lived> };

interface One {
  id: string;
  species: Species;
  condition: number;
  reserve: number | null;
}

const everyoneIn = ({ fish, colonies, plants }: SimulationState): One[] => [
  ...fish.map((one) => ({ id: one.id, species: one.species, condition: one.health, reserve: reserveIn(one) })),
  ...colonies.map((one) => ({ id: one.species, species: one.species, condition: one.condition, reserve: reserveIn(one) })),
  ...plants.map(({ id, species, condition }) => ({ id, species, condition, reserve: null })),
];

function livesOf(hours: readonly SimulationState[]): Forecast['lives'] {
  const lives: Record<string, { species: Species; condition: (number | null)[]; reserve: (number | null)[] }> = {};
  hours.forEach((state, hour) => {
    for (const { id, species, condition, reserve } of everyoneIn(state)) {
      const life = (lives[id] ??= { species, condition: hours.map(() => null), reserve: hours.map(() => null) });
      life.condition[hour] = condition;
      life.reserve[hour] = reserve;
    }
  });
  hours.forEach((state, hour) => {
    if (hour === 0 || state.logs.some(({ event, tick }) => event === 'plant-died' && tick >= state.tick - 1)) return;
    const kept = new Set(state.plants.map(({ id }) => id));
    for (const { id } of hours[hour - 1]!.plants) if (!kept.has(id)) delete lives[id];
  });
  return lives;
}

/** The two days this tank has ahead of it, lived through by the engine. */
export function forecast(life: Life): Forecast {
  const lived = [life.state];
  live(life, { untilTick: life.state.tick + HOURS_AHEAD, observe: (tank) => void lived.push(tank) });
  const reads = lived.map(readAll);
  return { ...(Object.fromEntries(GAUGE_IDS.map((id) => [id, reads.map((hour) => hour[id])])) as unknown as Record<GaugeId, Hours>), lives: livesOf(lived) };
}
