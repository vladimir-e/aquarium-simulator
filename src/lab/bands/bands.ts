import { DEFAULT_CONFIG } from '../../index.js';
import { edgesFor as edgesOfReadings, type Edge, type Edges as EdgesOf, type Household, type Side } from '../../readings/index.js';
import { ANIMALS, type AnimalSpecies } from '../draw/catalogue.js';
import { once } from '../once.js';
import { GAUGES, GAUGE_IDS, bandedBy, shown, type Gauge, type GaugeId } from './gauges.js';

export type { Edge, Side };
export type Edges = EdgesOf<GaugeId>;

/** Where something in the tank starts to be harmed: a species past its own range at once, a reading at its alert line. */
export const limitOf = ({ watch, alert, who }: Edge): number => (who ? watch : alert);

/** Where each figure of a tank leaves its band, for who is kept in it: the readings' own, in the units of the figures. */
export function edgesFor(household: Household): Edges {
  const held = edgesOfReadings(household, DEFAULT_CONFIG);
  return Object.fromEntries(
    GAUGE_IDS.flatMap((id) => {
      const gauge: Gauge = GAUGES[id];
      const { convert = (value): number => value } = gauge;
      const of = bandedBy(gauge);
      const sides = of && held[of];
      if (!sides) return [];
      const ends = Object.entries(sides).map(([side, edge]) => [side, { ...edge, watch: convert(edge.watch), alert: convert(edge.alert) }]);
      return [[id, Object.fromEntries(ends)]];
    })
  );
}

export const edgesOf = once(edgesFor);

/** Which side of its band a figure stands past, by the line `of` each edge, judged at the precision it is shown to. */
function sidePast(id: GaugeId, value: number | null | undefined, edges: Edges, of: (edge: Edge) => number): Side | null {
  if (value === null || value === undefined) return null;
  const { low, high } = edges[id] ?? {};
  if (low && shown(id, value) < shown(id, of(low))) return 'low';
  return high && shown(id, value) > shown(id, of(high)) ? 'high' : null;
}

/** Which side of what lives here can stand a figure is past. */
export const pastEdge = (id: GaugeId, value: number | null | undefined, edges: Edges): Side | null => sidePast(id, value, edges, limitOf);

/** Which side of its band a figure is out on. */
export const sideOut = (id: GaugeId, value: number | null | undefined, edges: Edges): Side | null => sidePast(id, value, edges, ({ watch }) => watch);

export type Severity = 'safe' | 'watch' | 'alert';

export const isOut = (severity: Severity | null | undefined): severity is 'watch' | 'alert' => severity === 'watch' || severity === 'alert';

export const OUT_IS = { watch: 'out of the safe range', alert: 'dangerous' } as const;

/** How a figure stands in this tank; null for one with no band here. */
export function severityOf(id: GaugeId, value: number | null | undefined, edges: Edges): Severity | null {
  const { low, high } = edges[id] ?? {};
  if (value === null || value === undefined || !(low || high)) return null;
  if (sidePast(id, value, edges, ({ alert }) => alert)) return 'alert';
  return sideOut(id, value, edges) ? 'watch' : 'safe';
}

const RANK: Record<Severity, number> = { safe: 0, watch: 1, alert: 2 };

const COUNTS: Partial<Record<number, string>> = { 3: 'three', 4: 'four', 5: 'five', 6: 'six', 7: 'seven' };

export const worst = (severities: Iterable<Severity | null>): Severity => {
  let found: Severity = 'safe';
  for (const each of severities) if (each && RANK[each] > RANK[found]) found = each;
  return found;
};

/** Some species together, as the subject of what they all need. */
export function kin(species: readonly AnimalSpecies[]): string {
  const names = species.map((one) => ANIMALS[one].many);
  return names.length > 2 ? `${COUNTS[names.length] ?? names.length} of the species here` : names.join(' and ');
}

export const theKin = (species: readonly AnimalSpecies[]): string => (species.length > 2 ? kin(species) : `the ${kin(species)}`);
