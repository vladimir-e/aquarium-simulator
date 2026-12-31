import {
  BLOOM_COVERAGE_LINE,
  BODY_LINE,
  COLONY_SPECIES_DATA,
  DEFAULT_CONFIG,
  FISH_SPECIES_DATA,
  HEALTHY_CONDITION,
  OXYGEN_EDGE,
  alertLines,
  waterLevelAlertLine,
  type Colony,
  type Fish,
  type SimulationState,
} from '../../index.js';
import { TABLE, bandOf, shareOf, type TableReading } from '../../cli/scenarios/readings.js';
import { ANIMALS, type AnimalSpecies } from '../draw/catalogue.js';
import { fahrenheit } from '../figures.js';
import { once } from '../once.js';
import { CONDITIONS, GAUGES, GAUGE_IDS, bandedBy, shown, type Gauge, type GaugeId } from './gauges.js';

/** One end of a figure's band: worth watching past `watch`, past `alert` in trouble. `who` it is the range of, where it is a species' own: all of them that share it. */
export interface Edge {
  watch: number;
  alert: number;
  who?: readonly AnimalSpecies[];
}

export type Side = 'low' | 'high';
export type Edges = Partial<Record<GaugeId, { [S in Side]?: Edge }>>;

/** Where something in the tank starts to be harmed: a species past its own range at once, a reading at its alert line. */
export const limitOf = ({ watch, alert, who }: Edge): number => (who ? watch : alert);

/** Who a tank's figures are judged for, and what else a band is worked out from. */
export interface Kept {
  fish: readonly Pick<Fish, 'species' | 'hardinessOffset'>[];
  colonies: readonly Pick<Colony, 'species'>[];
  plants: number;
  liters: number;
}

const keptIn = ({ fish, colonies, plants, tank }: SimulationState): Kept => ({ fish, colonies, plants: plants.length, liters: tank.capacity });

const linesFor = ({ fish, colonies }: Kept): ReturnType<typeof alertLines> => alertLines({ fish, colonies } as SimulationState);

type Range = readonly [number, number];

/** What no band binds: a floor of nothing, or a share that is whole. */
const FULL = 100;

/** The share of the way from full down to the engine's alert line that a waterline is watched over: the one band no reading table holds. */
const LEVEL_WATCHED = 0.2;

/** A band as the table has it, turned from the unit it prints into a gauge's. */
function ofTable(row: TableReading, { convert = (v): number => v, unit }: Gauge, kept: Kept): { [S in Side]?: Edge } {
  const band = bandOf(row, linesFor(kept));
  if (!band || shareOf(row)) return {};
  const printed = (value: number): number => row.shown?.(value, kept.liters) ?? value;
  const [origin, step] = [printed(0), printed(1) - printed(0)];
  const own = (edge: number): number => convert((edge - origin) / step);
  const [[low, high], [lowest, highest]] = [band.green, band.amber];
  return {
    ...(low > 0 && { low: { watch: own(low), alert: own(lowest) } }),
    ...(Number.isFinite(high) && !(unit === '%' && highest === FULL) && { high: { watch: own(high), alert: own(highest) } }),
  };
}

/** The narrowest range the animals here share, held inside the table's own alert lines or past them where a species goes further. */
function shared(species: AnimalSpecies[], range: (of: AnimalSpecies) => Range, table: { [S in Side]?: Edge }): { [S in Side]?: Edge } {
  if (species.length === 0) return {};
  const tightest = (end: 0 | 1, sign: 1 | -1): Edge => {
    const watch = sign * Math.max(...species.map((of) => sign * range(of)[end]));
    const who = species.filter((of) => range(of)[end] === watch);
    const alert = table[end === 0 ? 'low' : 'high']?.alert ?? watch;
    return { watch, alert: sign === 1 ? Math.min(watch, alert) : Math.max(watch, alert), who };
  };
  return { low: tightest(0, 1), high: tightest(1, -1) };
}

const traitsOf = (species: AnimalSpecies): { temperatureRange: Range; phRange: Range } => ({ ...FISH_SPECIES_DATA, ...COLONY_SPECIES_DATA })[species];

const inFahrenheit = ([low, high]: Range): Range => [fahrenheit(low), fahrenheit(high)];

/** The ranges of its own a species is kept in. */
export const RANGES = {
  temperature: (of: AnimalSpecies): Range => inFahrenheit(traitsOf(of).temperatureRange),
  ph: (of: AnimalSpecies): Range => traitsOf(of).phRange,
} satisfies Partial<Record<GaugeId, (of: AnimalSpecies) => Range>>;

/** The engine raises its own alarm at these, whatever a table calls amber. */
function alarms(kept: Kept): Partial<Record<GaugeId, { side: Side; at: number }>> {
  const lines = linesFor(kept);
  const over = (at: number): { side: Side; at: number } => ({ side: 'high', at });
  return {
    freeAmmonia: over(lines.ammonia),
    nitrite: over(lines.nitrite),
    nitrate: over(lines.nitrate),
    co2: over(lines.co2),
    oxygen: { side: 'low', at: OXYGEN_EDGE },
    film: over(BLOOM_COVERAGE_LINE),
    greenWater: over(BLOOM_COVERAGE_LINE),
    bodies: over(BODY_LINE),
  };
}

const levelBand = (): { low: Edge } => {
  const alert = waterLevelAlertLine(DEFAULT_CONFIG);
  return { low: { watch: alert + (FULL - alert) * LEVEL_WATCHED, alert } };
};

const inTable = (id: GaugeId): TableReading | undefined => {
  const of = bandedBy(GAUGES[id]);
  return TABLE.find((row) => row.id === of);
};

/** Banded for the floor a keeper means to plant and light, which nothing in a tank says: whoever goes short of light there shows it in its condition. */
const UNJUDGED: readonly GaugeId[] = ['cover', 'shade', 'floorLight'];

/** What harms animals and feeds plants, or that plants make for themselves: a cycle run without fish is no alarm. */
const ANIMALS_MIND: readonly (readonly [GaugeId, Side])[] = [
  ['ammonia', 'high'],
  ['freeAmmonia', 'high'],
  ['nitrite', 'high'],
  ['co2', 'high'],
  ['oxygen', 'low'],
];

/**
 * Where each figure of a tank leaves its band, for who is kept in it. An empty
 * tank has nobody to be out of a band for, and is judged by its waterline alone.
 */
export function edgesFor(kept: Kept): Edges {
  const species = [...new Set([...kept.fish, ...kept.colonies].map((one) => one.species))];
  const edges: Edges = { level: levelBand() };
  if (species.length + kept.plants === 0) return edges;

  for (const id of GAUGE_IDS) {
    const row = inTable(id);
    if (row && !UNJUDGED.includes(id)) edges[id] = ofTable(row, GAUGES[id], kept);
  }
  for (const id of CONDITIONS) edges[id] = { low: { watch: HEALTHY_CONDITION, alert: edges[id]!.low!.alert } };
  for (const [id, range] of Object.entries(RANGES) as [keyof typeof RANGES, (of: AnimalSpecies) => Range][]) {
    edges[id] = shared(species, range, edges[id] ?? {});
  }
  for (const [id, { side, at }] of Object.entries(alarms(kept)) as [GaugeId, { side: Side; at: number }][]) {
    const watch = edges[id]?.[side]?.watch ?? at;
    edges[id] = { ...edges[id], [side]: { watch: side === 'low' ? Math.max(watch, at) : Math.min(watch, at), alert: at } };
  }
  if (species.length === 0) for (const [id, side] of ANIMALS_MIND) delete edges[id]?.[side];
  return edges;
}

export const edgesOf = once((state: SimulationState): Edges => edgesFor(keptIn(state)));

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
