import type { SimulationState } from '../../index.js';
import type { Keeper } from '../../keeper/index.js';
import { mostWrong, type Judged, type Out } from '../lenses/finding.js';
import type { HandId, Reach } from '../terms.js';
import { edgesOf, type Side } from './bands.js';
import { DEVICES } from './devices.js';
import { GAUGES, readAll, say, sayWithUnit, type GaugeId } from './gauges.js';
import { HANDS, reached, titleOf } from './index.js';

export interface Lead {
  reach: Reach;
  title: string;
  /** What it does to the figure it is for, the hour it is done. */
  result: string;
}

const lower = (name: string): string => (/^(p?[A-Z]{2}|pH)/.test(name) ? name : name[0]!.toLowerCase() + name.slice(1));

/** The hands that put each figure right, best first. One the tank does not take, or that leaves the figure no better, makes way for the next. */
const MENDS: Record<Judged, readonly HandId[] | Record<Side, readonly HandId[]>> = {
  bodies: ['removeBodies'],
  freeAmmonia: ['filter', 'waterChange'],
  nitrite: ['filter', 'waterChange'],
  oxygen: ['filter', 'airPump', 'waterChange'],
  temperature: { low: ['heater', 'waterChange'], high: ['waterChange'] },
  co2: ['airPump', 'waterChange'],
  ammonia: ['filter', 'waterChange'],
  ph: ['waterChange'],
  nitrate: ['waterChange'],
  level: ['topOff'],
  fishCondition: [],
  crawlerCondition: [],
  plantCondition: ['light'],
  fishFed: ['feed'],
  kh: ['waterChange'],
  gh: ['waterChange'],
  phosphate: ['waterChange'],
  waste: ['waterChange'],
  mulm: ['waterChange'],
  greenWater: ['waterChange'],
  film: ['scrubAlgae'],
};

/** ppm of ammonia the bacteria of a cycling tank have eaten a dose down to when it is time for another. */
const EATEN = 0.25;

/** What a tank with nothing wrong wants next. */
function routine(state: SimulationState): { hand: HandId; for: GaugeId } | null {
  if (state.fish.length + state.colonies.length + state.plants.length > 0) return { hand: 'waterChange', for: 'nitrate' };
  if (!state.equipment.filter.enabled) return { hand: 'filter', for: 'flow' };
  return (GAUGES.ammonia.read(state) ?? Infinity) < EATEN ? { hand: 'doseAmmonia', for: 'ammonia' } : null;
}

function opened(state: SimulationState, keeper: Keeper, hand: HandId): { reach: Reach; after: SimulationState } | null {
  const settings = HANDS[hand].start(state, keeper);
  if (typeof settings === 'string') return null;
  const reach = { hand, settings };
  return { reach, after: reached(state, reach) };
}

const changes = (gauge: GaugeId, state: SimulationState, after: SimulationState): string =>
  `${lower(GAUGES[gauge].name)} ${say(gauge, GAUGES[gauge].read(state))} to ${sayWithUnit(gauge, GAUGES[gauge].read(after))}, now`;

function mend(state: SimulationState, keeper: Keeper, { gauge, side, value }: Out): Lead | null {
  const mends = MENDS[gauge];
  for (const hand of 'low' in mends ? mends[side] : mends) {
    const found = opened(state, keeper, hand);
    if (!found || found.after === state) continue;
    const { reach, after } = found;
    const title = titleOf(reach, state);
    if (hand in DEVICES || hand === 'feed') return { reach, title, result: `${lower(GAUGES[gauge].name)} is at ${sayWithUnit(gauge, value)}` };
    const then = GAUGES[gauge].read(after);
    const isBetter = then !== null && say(gauge, then) !== say(gauge, value) && (side === 'high' ? then < value : then > value);
    if (isBetter) return { reach, title, result: changes(gauge, state, after) };
  }
  return null;
}

/** What to do first: what mends the finding, or with nothing wrong the tank's routine. */
export function leadFor(state: SimulationState, keeper: Keeper): Lead | null {
  const out = mostWrong(readAll(state), edgesOf(state));
  const mended = out && mend(state, keeper, out);
  if (mended) return mended;
  const next = routine(state);
  const found = next && opened(state, keeper, next.hand);
  return found && { reach: found.reach, title: titleOf(found.reach, state), result: changes(next.for, state, found.after) };
}
