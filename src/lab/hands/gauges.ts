import {
  BLOOM_COVERAGE_LINE,
  BLOOM_VISIBLE_LINE,
  COLONY_SPECIES_DATA,
  DEFAULT_CONFIG,
  FISH_SPECIES_DATA,
  OXYGEN_COMFORT,
  OXYGEN_EDGE,
  alertLines,
  calculateEvaporationRatePerDay,
  dailyLightIntegral,
  headCount,
  totalFishMass,
  waterLevelAlertLine,
  type SimulationState,
} from '../../index.js';
import { READINGS, type ReadingId } from '../../readings/index.js';
import { ANIMALS, type AnimalSpecies } from '../draw/catalogue.js';
import { LITERS_PER_GALLON, fahrenheit } from '../figures.js';

/** One figure a hand on the tank moves, as a keeper reads it: gallons, °F, and no engine words. */
export interface Gauge {
  name: string;
  unit: string;
  digits: number;
  read: (state: SimulationState) => number | null;
}

/** Engine units to a billion cells. */
const CELLS_PER_BILLION = 1000;

const reading = (id: ReadingId, name: string, unit: string, digits: number, convert = (v: number): number => v): Gauge => ({
  name,
  unit,
  digits,
  read: (state): number | null => {
    const value = READINGS[id].read(state, DEFAULT_CONFIG);
    return value === null ? null : convert(value);
  },
});

const figure = (name: string, unit: string, digits: number, read: (state: SimulationState) => number): Gauge => ({ name, unit, digits, read });

const inBed = (name: string, nutrient: 'nitrate' | 'phosphate' | 'potassium' | 'iron'): Gauge =>
  figure(name, 'mg', 0, ({ equipment }) => equipment.substrate.nutrients[nutrient]);

const billions = (units: number): number => units / CELLS_PER_BILLION;
const gallonsOf = (liters: number): number => liters / LITERS_PER_GALLON;

export const GAUGES = {
  ammonia: reading('tan', 'Ammonia', 'ppm', 2),
  freeAmmonia: reading('nh3', 'Free ammonia', 'ppm', 3),
  nitrite: reading('no2', 'Nitrite', 'ppm', 2),
  nitrate: reading('no3', 'Nitrate', 'ppm', 1),
  phosphate: reading('po4', 'Phosphate', 'ppm', 2),
  potassium: reading('k', 'Potassium', 'ppm', 1),
  iron: reading('fe', 'Iron', 'ppm', 2),
  ammoniaBacteria: reading('aob', 'Ammonia bacteria', 'bn', 1, billions),
  nitriteBacteria: reading('nob', 'Nitrite bacteria', 'bn', 1, billions),
  oxygen: reading('o2', 'Oxygen', 'mg/L', 1),
  co2: reading('co2', 'CO₂', 'mg/L', 1),
  ph: reading('ph', 'pH', '', 2),
  kh: reading('kh', 'KH', 'dKH', 1),
  gh: reading('gh', 'GH', 'dGH', 1),
  temperature: reading('temp', 'Temperature', '°F', 1, fahrenheit),
  level: reading('level', 'Water level', '%', 1),
  water: figure('Water', 'gal', 1, ({ resources }) => gallonsOf(resources.water)),
  evaporation: figure('Evaporates', 'gal/day', 2, (state) =>
    gallonsOf((calculateEvaporationRatePerDay(state, DEFAULT_CONFIG.evaporation) / 100) * state.resources.water)
  ),
  flow: figure('Flow', 'gal/h', 0, ({ resources }) => gallonsOf(resources.flow)),
  light: reading('light', 'Light at the bed', 'PAR', 0),
  dailyLight: figure('Light in a day', 'mol/m²', 1, ({ resources }) => dailyLightIntegral(resources.lightByHour)),
  food: reading('food', 'Food in the water', 'g', 2),
  waste: reading('waste', 'Waste', 'g', 2),
  bodies: reading('bodies', 'Bodies', 'g', 2),
  mulm: reading('mulm', 'Mulm in the bed', 'g', 1),
  debris: reading('debris', 'Dirt in the filter', 'g', 1),
  bedNitrate: inBed('Nitrate in the bed', 'nitrate'),
  bedPhosphate: inBed('Phosphate in the bed', 'phosphate'),
  bedPotassium: inBed('Potassium in the bed', 'potassium'),
  bedIron: inBed('Iron in the bed', 'iron'),
  film: reading('film', 'Film', '%', 1),
  greenWater: reading('green_water', 'Green water', '%', 1),
  fish: reading('fish', 'Fish', '', 0),
  fry: reading('fry', 'Fry', '', 0),
  fishWeight: figure('Fish, together', 'g', 1, ({ fish }) => totalFishMass(fish)),
  fishFed: reading('fish_reserve', 'Fish well fed', '%', 0),
  crawlers: figure('Snails and shrimp', '', 0, ({ colonies }) => colonies.reduce((sum, colony) => sum + headCount(colony), 0)),
  plants: reading('plants', 'Plants', '', 0),
  plantSize: figure('Plants, full grown', '', 1, (state) => READINGS.plant_size.read(state) / 100),
  plantCondition: reading('plant_cond', 'Plant condition', '%', 0),
  cover: reading('cover', 'Floor covered', '%', 0, (share) => share * 100),
  pieces: figure('Stone and wood', '', 0, ({ equipment }) => equipment.hardscape.items.length),
} satisfies Record<string, Gauge>;

export type GaugeId = keyof typeof GAUGES;
export const GAUGE_IDS = Object.keys(GAUGES) as GaugeId[];

export type Reads = Record<GaugeId, number | null>;

export const readAll = (state: SimulationState): Reads =>
  Object.fromEntries(GAUGE_IDS.map((id) => [id, GAUGES[id].read(state)])) as Reads;

/** A figure at its gauge's precision, without its unit. */
export function say(id: GaugeId, value: number | null | undefined): string {
  if (value === null || value === undefined) return '–';
  const { digits } = GAUGES[id];
  const text = value.toFixed(digits);
  return Number(text) === 0 ? (0).toFixed(digits) : text.replace('-', '−');
}

export function sayWithUnit(id: GaugeId, value: number | null): string {
  const { unit } = GAUGES[id];
  if (value === null || unit === '') return say(id, value);
  return `${say(id, value)}${unit === '%' ? '' : ' '}${unit}`;
}

/** Where a figure stops being safe in this tank, from where on it is worth watching, and who needs it to stay inside where someone does. */
export interface Edge {
  at: number;
  watch: number;
  who?: AnimalSpecies;
}

export type Edges = Partial<Record<GaugeId, { low?: Edge; high?: Edge }>>;

type Range = readonly [number, number];

/** The last share of the way to an edge, where the engine draws no line of its own to watch from: from nothing, from full, or from the middle of a range. */
const WATCHED_SHARE = 0.2;
const upTo = (at: number): { high: Edge } => ({ high: { at, watch: at * (1 - WATCHED_SHARE) } });

/** The narrowest range the animals here share. */
function narrowest(species: AnimalSpecies[], range: (of: AnimalSpecies) => Range): { low?: Edge; high?: Edge } {
  if (species.length === 0) return {};
  const tightest = (end: 0 | 1, tighter: (a: number, b: number) => boolean): Edge => {
    const who = species.reduce((a, b) => (tighter(range(b)[end], range(a)[end]) ? b : a));
    const [low, high] = range(who);
    const margin = ((high - low) / 2) * WATCHED_SHARE;
    return { at: range(who)[end], watch: end === 0 ? low + margin : high - margin, who };
  };
  return { low: tightest(0, (a, b) => a > b), high: tightest(1, (a, b) => a < b) };
}

const traitsOf = (species: AnimalSpecies): { temperatureRange: Range; phRange: Range } =>
  ({ ...FISH_SPECIES_DATA, ...COLONY_SPECIES_DATA })[species];

export function edgesOf(state: SimulationState): Edges {
  const species = [...new Set([...state.fish, ...state.colonies].map((one) => one.species))];
  const lines = alertLines(state);
  const lowest = waterLevelAlertLine(DEFAULT_CONFIG);
  const bloom = { high: { at: BLOOM_COVERAGE_LINE, watch: BLOOM_VISIBLE_LINE } };
  return {
    freeAmmonia: upTo(lines.ammonia),
    nitrite: upTo(lines.nitrite),
    nitrate: upTo(lines.nitrate),
    co2: upTo(lines.co2),
    oxygen: { low: { at: OXYGEN_EDGE, watch: OXYGEN_COMFORT } },
    level: { low: { at: lowest, watch: lowest + (100 - lowest) * WATCHED_SHARE } },
    film: bloom,
    greenWater: bloom,
    temperature: narrowest(species, (of) => {
      const [low, high] = traitsOf(of).temperatureRange;
      return [fahrenheit(low), fahrenheit(high)];
    }),
    ph: narrowest(species, (of) => traitsOf(of).phRange),
  };
}

export type Side = 'low' | 'high';

/** Which side of its safe range a figure stands past, judged at the precision it is shown to. */
export function pastEdge(id: GaugeId, value: number | null | undefined, edges: Edges): Side | null {
  if (value === null || value === undefined) return null;
  const shown = Number(value.toFixed(GAUGES[id].digits));
  const { low, high } = edges[id] ?? {};
  if (low && shown < Number(low.at.toFixed(GAUGES[id].digits))) return 'low';
  if (high && shown > Number(high.at.toFixed(GAUGES[id].digits))) return 'high';
  return null;
}

export type Severity = 'safe' | 'watch' | 'alert';

/** How a figure stands in this tank; null for one with no edge here. */
export function severityOf(id: GaugeId, value: number | null | undefined, edges: Edges): Severity | null {
  const { low, high } = edges[id] ?? {};
  if (value === null || value === undefined || !(low || high)) return null;
  if (pastEdge(id, value, edges)) return 'alert';
  return (low && value < low.watch) || (high && value > high.watch) ? 'watch' : 'safe';
}

export const kin = (species: AnimalSpecies): string => ANIMALS[species].many;
