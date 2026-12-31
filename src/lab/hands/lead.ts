import { BLOOM_COVERAGE_LINE, BODY_LINE, onTheGlass, type SimulationState } from '../../index.js';
import type { Keeper } from '../../keeper/index.js';
import { GAUGES, edgesOf, pastEdge, readAll, say, sayWithUnit, type GaugeId } from './gauges.js';
import type { HandId, Reach } from '../terms.js';
import { HANDS, reached, titleOf } from './index.js';

export interface Lead {
  reach: Reach;
  title: string;
  /** What it does to the figure it is for, the hour it is done. */
  result: string;
}

const lower = (name: string): string => (/^(p?[A-Z]{2}|pH)/.test(name) ? name : name[0]!.toLowerCase() + name.slice(1));

const DISSOLVED: readonly GaugeId[] = ['freeAmmonia', 'nitrite', 'co2', 'nitrate'];

/** ppm of ammonia the bacteria of a cycling tank have eaten a dose down to when it is time for another. */
const EATEN = 0.25;

function wanted(state: SimulationState): { hand: HandId; for: GaugeId } | null {
  const [reads, edges] = [readAll(state), edgesOf(state)];
  const isPast = (id: GaugeId): boolean => pastEdge(id, reads[id], edges) !== null;
  const living = state.fish.length + state.colonies.length + state.plants.length;

  if (state.resources.carrion.grams > BODY_LINE) return { hand: 'removeBodies', for: 'bodies' };
  const high = living > 0 ? DISSOLVED.find(isPast) : undefined;
  if (high) return { hand: 'waterChange', for: high };
  if (isPast('level')) return { hand: 'topOff', for: 'level' };
  if (Object.values(onTheGlass(state)).some((coverage) => coverage > BLOOM_COVERAGE_LINE)) return { hand: 'scrubAlgae', for: 'film' };
  if (living > 0) return { hand: 'waterChange', for: 'nitrate' };
  if (!state.equipment.filter.enabled) return { hand: 'filter', for: 'flow' };
  return (reads.ammonia ?? Infinity) < EATEN ? { hand: 'doseAmmonia', for: 'ammonia' } : null;
}

export function leadFor(state: SimulationState, keeper: Keeper): Lead | null {
  const want = wanted(state);
  if (!want) return null;
  const { hand, for: gauge } = want;
  const settings = HANDS[hand].start(state, keeper);
  if (typeof settings === 'string') return null;
  const reach = { hand, settings };
  const [now, after] = [state, reached(state, reach)].map((tank) => GAUGES[gauge].read(tank)) as [number | null, number | null];
  return { reach, title: titleOf(reach, state), result: `${lower(GAUGES[gauge].name)} ${say(gauge, now)} to ${sayWithUnit(gauge, after)}, now` };
}
