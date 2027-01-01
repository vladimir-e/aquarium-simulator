import type { SimulationState } from '../../index.js';
import { openKeeper, runForward } from '../../keeper/index.js';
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

/** Every gauge by the hour, the hour it starts from first, and everyone who lived through any of them, a colony by its species. Whom the keeper took out on the way is not among them: they have not died. */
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

/** Two days of a tank by the hour, the hour it starts from first, and whom the keeper took out in them by the hour that opened with it. */
export interface TwoDays {
  hours: SimulationState[];
  takenOut: ReadonlyMap<number, readonly string[]>;
}

const idsIn = (state: SimulationState): string[] => everyoneIn(state).map(({ id }) => id);

function outOf(before: SimulationState, after: SimulationState): string[] {
  const kept = new Set(idsIn(after));
  return idsIn(before).filter((id) => !kept.has(id));
}

/** The two days this tank has ahead of it, lived through by the engine. The keeper comes only as a stretch opens, so whom they take out is told apart there from those the hour then kills. */
export function twoDaysOf(life: Life): TwoDays {
  const { tick } = life.state;
  const hours = [life.state];
  const takenOut = new Map<number, string[]>();
  live(life, { untilTick: tick + HOURS_AHEAD, observe: (tank) => void hours.push(tank) }, (from, options) => {
    const { keeper, config } = options;
    if (keeper.schedule.length > 0) takenOut.set(from.tick - tick, outOf(from, openKeeper(from, keeper, config)(from)));
    return runForward(from, options);
  });
  return { hours, takenOut };
}

function livesOf({ hours, takenOut }: TwoDays): Forecast['lives'] {
  const lives: Record<string, { species: Species; condition: (number | null)[]; reserve: (number | null)[] }> = {};
  hours.forEach((state, hour) => {
    for (const { id, species, condition, reserve } of everyoneIn(state)) {
      const life = (lives[id] ??= { species, condition: hours.map(() => null), reserve: hours.map(() => null) });
      life.condition[hour] = condition;
      life.reserve[hour] = reserve;
    }
    for (const id of takenOut.get(hour) ?? []) delete lives[id];
  });
  return lives;
}

export function forecastOf(ahead: TwoDays): Forecast {
  const reads = ahead.hours.map(readAll);
  return { ...(Object.fromEntries(GAUGE_IDS.map((id) => [id, reads.map((hour) => hour[id])])) as unknown as Record<GaugeId, Hours>), lives: livesOf(ahead) };
}

export const forecast = (life: Life): Forecast => forecastOf(twoDaysOf(life));
