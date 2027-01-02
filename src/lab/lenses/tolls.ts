import { isColonySpecies, type Harm } from '../../index.js';
import type { GaugeId } from '../bands/gauges.js';
import type { Side } from '../bands/bands.js';
import { drawingOf, isAnimal, type Species } from '../draw/catalogue.js';
import { DAY, capital, listed } from '../figures.js';
import { REPAIR } from '../run/day.js';
import { tollOn, tollsOf, type Cost, type Lived, type Toll } from './condition.js';

/** What harms an organism, by the engine's name for it, as the subject of what it takes. */
export const HARMS: Record<Harm, string> = {
  ph: 'pH',
  gh: 'hardness',
  shell: 'soft water on their shells',
  ammonia: 'ammonia',
  nitrite: 'nitrite',
  nitrate: 'nitrate',
  co2: 'CO₂',
  oxygen: 'thin oxygen',
  starvation: 'hunger',
  waterLevel: 'low water',
  flow: 'the current',
  temperature: 'the temperature',
  age: 'age',
  light: 'too much light',
  nutrients: 'lack of plant food',
};

/** What gives condition back, by the engine's name for it and by the reserve's own. */
export const HELPS: Record<string, string> = {
  oxygen: 'oxygen',
  ph: 'pH',
  plants: 'plants around it',
  co2: 'CO₂',
  [REPAIR]: 'repair by reserve',
};

/** The harm a figure out of its band does. */
const BY: Partial<Record<GaugeId, Harm>> = {
  freeAmmonia: 'ammonia',
  ammonia: 'ammonia',
  nitrite: 'nitrite',
  nitrate: 'nitrate',
  co2: 'co2',
  temperature: 'temperature',
  ph: 'ph',
  gh: 'gh',
  level: 'waterLevel',
};

export const sayPoints = (points: number): string => points.toFixed(1);
const written = (points: number): number => Number(sayPoints(points));

/** Points in a day worth a word where nothing is wrong. */
const WORTH_TELLING = 0.5;

export const notableCost = ({ costs }: Toll): Cost | null => costs.find(({ points }) => points >= WORTH_TELLING) ?? null;

/** The two that took most, the second only where it is worth a word. */
const gravest = ([first, second]: readonly Cost[]): Cost[] => [...(first ? [first] : []), ...(second && second.points >= WORTH_TELLING ? [second] : [])];

/** What took most from one, by name. */
export const sayHarms = ({ costs }: Toll): string => listed(gravest(costs).map(({ by }) => HARMS[by]));

const inTheLast = (hours: number): string => `in the last ${hours >= DAY ? 'day' : hours === 1 ? 'hour' : `${hours} hours`}`;

/** Points short of all it lost, or past it, that one still made it back. */
const EVEN = 0.5;

/** Points left out of a sum that would show in it. */
const SHOWS = 0.1;

/** What one lost to the first two of its costs, and what it made back. The rest of them are counted in where the two alone would not add up. */
function sayLost(subject: string, costs: readonly Cost[], toll: Toll, from: string, who: string): string {
  const { hours, earned, net } = toll;
  const [first, second] = gravest(costs) as [Cost, Cost?];
  const took = `${subject} took ${sayPoints(first.points)} condition${second ? ` and ${HARMS[second.by]} ${sayPoints(second.points)}` : ''} from ${from} ${inTheLast(hours)}`;
  if (Math.abs(net) < EVEN) return `${took}, and ${who} made it back.`;
  const all = costs.reduce((sum, { points }) => sum + points, 0);
  const told = first.points + (second?.points ?? 0);
  const isFalling = toll.course === 'falling';
  const rest = all - told >= SHOWS ? `, ${sayPoints(all)} with the rest` : '';
  if (written(earned) === 0) return `${took}${rest}, and ${who} made nothing back.`;
  return `${took}${rest}, ${isFalling ? `more than the ${sayPoints(earned)} ${who} made back` : `and ${who} made back ${sayPoints(earned)}`}.`;
}

const isFelt = ({ points }: Cost): boolean => written(points) > 0;

/** What its last day cost one and gave it back. */
export function sayToll(toll: Toll, from: string, who: 'it' | 'they'): string | null {
  const [first] = toll.costs;
  return first && isFelt(first) ? sayLost(capital(HARMS[first.by]), toll.costs, toll, from, who) : null;
}

/** A species as whoever something is taken from, and what it is called after. */
export function sufferers(species: Species, count: number): [from: string, who: 'it' | 'they'] {
  const { one, many } = drawingOf(species);
  return count === 1 ? [`the ${one}`, 'it'] : [`the ${many}`, 'they'];
}

/** Who paid most for a figure out of its band, and whether they could; null for one no condition answers to, or where some have no hour on record. `deaths` tells of those the log has dying while it was out. */
export function sayCostOf(gauge: GaugeId, side: Side, tank: Lived, deaths: string | null): string | null {
  const by = gauge === 'oxygen' && side === 'low' ? 'oxygen' : BY[gauge];
  const lived = new Map<Species, Set<string>>();
  for (const { fares } of tank.day) {
    for (const [species, all] of Object.entries(fares) as [Species, object][]) {
      if (isAnimal(species)) lived.set(species, new Set([...(lived.get(species) ?? []), ...Object.keys(all)]));
    }
  }
  if (!by || lived.size === 0) return null;
  const [most] = [...lived]
    .flatMap(([species, ids]) =>
      [...ids].flatMap((id) => {
        const toll = tollOn(tank, species, id);
        const cost = toll?.costs.find((each) => each.by === by && isFelt(each));
        return toll && cost ? [{ species, toll, cost, count: isColonySpecies(species) ? Infinity : ids.size }] : [];
      })
    )
    .sort((a, b) => b.cost.points - a.cost.points);
  if (!most) {
    const { fish, colonies } = tank.state;
    const isKnown = [...fish, ...colonies].every(({ species }) => tollsOf(tank, species).every((toll) => toll !== null));
    return isKnown ? ['It hurt nobody here in the last day.', ...(deaths ? [deaths] : [])].join(' ') : deaths;
  }
  const { species, toll, cost, count } = most;
  return sayLost('It', [cost, ...toll.costs.filter((each) => each !== cost)], toll, ...sufferers(species, count));
}
