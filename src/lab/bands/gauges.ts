import {
  calculateEvaporationRatePerDay,
  colonyParams,
  dailyLightIntegral,
  fishParams,
  hardnessSites,
  headCount,
  totalFishMass,
  wellFed,
  toFahrenheit,
  type Colony,
  type Fish,
  type SimulationState,
} from '../../index.js';
import { READINGS, type ReadingId } from '../../readings/index.js';
import { inGallons, uncapital } from '../figures.js';
import { surroundingsOf } from './surroundings.js';

/** One figure a hand on the tank moves, as a keeper reads it: gallons, °F, and no engine words. */
export interface Gauge {
  name: string;
  unit: string;
  digits: number;
  read: (state: SimulationState) => number | null;
  /** The engine's own reading behind it, and what turns that into this. */
  of?: ReadingId;
  convert?: (value: number) => number;
  /** The engine's reading whose band it is held to, where that is not its own. */
  heldTo?: ReadingId;
  /** Rounded up to its last digit, as the engine's own alert has it: what is there is never told as less. */
  isCeiled?: true;
}

/** % of its food reserve a fish or a colony has left, on the measure the reading of all the fish has. */
export const reserveIn = (animal: Fish | Colony): number => 100 * wellFed(animal.budget, 'sex' in animal ? fishParams(animal) : colonyParams(animal.species));

/** Engine units to a billion cells. */
const CELLS_PER_BILLION = 1000;

export const bandedBy = ({ heldTo, of }: Gauge): ReadingId | undefined => heldTo ?? of;

const reading = (id: ReadingId, name: string, unit: string, digits: number, convert = (v: number): number => v): Gauge => ({
  name,
  unit,
  digits,
  of: id,
  convert,
  read: (state): number | null => {
    const value = READINGS[id].read(state);
    return value === null ? null : convert(value);
  },
});

const figure = (name: string, unit: string, digits: number, read: (state: SimulationState) => number): Gauge => ({ name, unit, digits, read });

const weakest = (name: string, heldTo: ReadingId, conditions: (state: SimulationState) => number[]): Gauge => ({
  name,
  unit: '%',
  digits: 0,
  heldTo,
  read: (state): number | null => {
    const all = conditions(state);
    return all.length === 0 ? null : Math.min(...all);
  },
});

const inBed = (name: string, nutrient: 'nitrate' | 'phosphate' | 'potassium' | 'iron'): Gauge =>
  figure(name, 'mg', 0, ({ equipment }) => equipment.substrate.nutrients[nutrient]);

export const billions = (units: number): number => units / CELLS_PER_BILLION;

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
  nitrosomonas: reading('nitrosomonas', 'Quick ammonia bacteria', 'bn', 1, billions),
  comammox: reading('comammox', 'Slow ammonia bacteria', 'bn', 1, billions),
  filterAmmoniaBacteria: reading('media_aob', 'Ammonia bacteria in the filter', 'bn', 1, billions),
  filterNitriteBacteria: reading('media_nob', 'Nitrite bacteria in the filter', 'bn', 1, billions),
  oxygen: reading('o2', 'Oxygen', 'mg/L', 1),
  co2: reading('co2', 'CO₂', 'mg/L', 1),
  ph: reading('ph', 'pH', '', 2),
  kh: reading('kh', 'KH', 'dKH', 1),
  gh: reading('gh', 'GH', 'dGH', 1),
  soilReserve: {
    name: 'Soil reserve',
    unit: '%',
    digits: 0,
    read: ({ equipment: { substrate }, tank }): number | null => {
      const sites = hardnessSites(substrate.type, tank.capacity);
      return sites > 0 ? 100 * (1 - substrate.hardness / sites) : null;
    },
  },
  temperature: reading('temp', 'Temperature', '°F', 1, toFahrenheit),
  level: reading('level', 'Water level', '%', 1),
  water: figure('Water', 'gal', 1, ({ resources }) => inGallons(resources.water)),
  evaporation: figure('Evaporates', 'gal/day', 2, (state) =>
    inGallons((calculateEvaporationRatePerDay(state) / 100) * state.resources.water)
  ),
  flow: figure('Flow', 'gal/h', 0, (state) => inGallons(surroundingsOf(state).flow)),
  filterFlow: reading('filter_flow', 'Filter flow', 'gal/h', 0, inGallons),
  light: reading('light', 'Light at the bed', 'PAR', 0),
  floorLight: reading('floor_par', 'Light under leaves', 'PAR', 0),
  shade: reading('shade', 'Shade of the leaves', '%', 0, (share) => share * 100),
  dailyLight: figure('Daily light', 'mol/m²', 1, ({ lightByHour }) => dailyLightIntegral(lightByHour)),
  food: reading('food', 'Food in the water', 'g', 2),
  waste: reading('waste', 'Waste', 'g', 2),
  bodies: { ...reading('bodies', 'Bodies', 'g', 2), isCeiled: true },
  mulm: reading('mulm', 'Mulm in the bed', 'g', 1),
  debris: reading('debris', 'Dirt in the filter', 'g', 1),
  rotting: reading('rotting', 'Left to rot', 'g', 1),
  bedNitrate: inBed('Bed nitrate', 'nitrate'),
  bedPhosphate: inBed('Bed phosphate', 'phosphate'),
  bedPotassium: inBed('Bed potassium', 'potassium'),
  bedIron: inBed('Bed iron', 'iron'),
  film: reading('film', 'Film on the glass', '%', 1),
  greenWater: reading('green_water', 'Green water', '%', 1),
  fish: reading('fish', 'Fish', '', 0),
  fry: reading('fry', 'Fry', '', 0),
  animalsDied: reading('animals_died', 'Animals that died', '', 0),
  fishWeight: figure('Fish, together', 'g', 1, ({ fish }) => totalFishMass(fish)),
  fishSize: reading('fish_mass', 'Weight of a fish', 'g', 2),
  fishCondition: reading('fish_health', 'Fish condition', '%', 0),
  weakestFish: weakest('Weakest fish', 'fish_health', ({ fish }) => fish.map(({ health }) => health)),
  fishFed: reading('fish_reserve', 'Food reserve', '%', 0),
  crawlers: figure('Snails and shrimp', '', 0, ({ colonies }) => colonies.reduce((sum, colony) => sum + headCount(colony), 0)),
  crawlerCondition: {
    name: 'Snail and shrimp condition',
    unit: '%',
    digits: 0,
    heldTo: 'cherry_shrimp_condition',
    read: ({ colonies }): number | null => (colonies.length === 0 ? null : Math.min(...colonies.map(({ condition }) => condition))),
  },
  bladderSnails: reading('pest_snail_mass', 'Bladder snail weight', 'g', 2),
  bladderSnailCondition: reading('pest_snail_condition', 'Bladder snail condition', '%', 0),
  nerites: reading('nerite_mass', 'Nerite weight', 'g', 2),
  neriteCondition: reading('nerite_condition', 'Nerite condition', '%', 0),
  cherryShrimp: reading('cherry_shrimp_mass', 'Cherry shrimp weight', 'g', 2),
  cherryShrimpCondition: reading('cherry_shrimp_condition', 'Cherry shrimp condition', '%', 0),
  amanoShrimp: reading('amano_shrimp_mass', 'Amano shrimp weight', 'g', 2),
  amanoShrimpCondition: reading('amano_shrimp_condition', 'Amano shrimp condition', '%', 0),
  plants: reading('plants', 'Plants', '', 0),
  plantsDied: reading('plants_died', 'Plants that died', '', 0),
  plantSize: reading('plant_size', 'Plant growth', '', 1, (percent) => percent / 100),
  plantCondition: reading('plant_cond', 'Plant condition', '%', 0),
  weakestPlant: weakest('Weakest plant', 'plant_cond', ({ plants }) => plants.map(({ condition }) => condition)),
  cover: reading('cover', 'Floor covered', '%', 0, (share) => share * 100),
  pieces: figure('Stone and wood', '', 0, ({ equipment }) => equipment.hardscape.items.length),
} satisfies Record<string, Gauge>;

export type GaugeId = keyof typeof GAUGES;
/** The counts of bacteria, that are only ever wanted larger. */
export const BACTERIA = ['ammoniaBacteria', 'nitriteBacteria', 'nitrosomonas', 'comammox', 'filterAmmoniaBacteria', 'filterNitriteBacteria'] as const satisfies readonly GaugeId[];

/** How an organism stands, from nothing to whole: some of a kind together, or the weakest of them. */
export const CONDITIONS = [
  'fishCondition',
  'weakestFish',
  'crawlerCondition',
  'bladderSnailCondition',
  'neriteCondition',
  'cherryShrimpCondition',
  'amanoShrimpCondition',
  'plantCondition',
  'weakestPlant',
] as const satisfies readonly GaugeId[];

export const GAUGE_IDS = Object.keys(GAUGES) as GaugeId[];

/** The figure an engine's reading is shown as. */
export const gaugeOf = (id: ReadingId): GaugeId => GAUGE_IDS.find((gauge) => (GAUGES[gauge] as Gauge).of === id)!;

export type Reads = Record<GaugeId, number | null>;

export const readAll = (state: SimulationState): Reads =>
  Object.fromEntries(GAUGE_IDS.map((id) => [id, GAUGES[id].read(state)])) as Reads;

function written(id: GaugeId, value: number): string {
  const { digits, isCeiled }: Gauge = GAUGES[id];
  const text = value.toFixed(digits);
  const step = 10 ** -digits;
  return isCeiled && Number(text) !== 0 && value - Number(text) > step * 1e-6 ? (Number(text) + step).toFixed(digits) : text;
}

/** A figure as it is shown and judged: at its gauge's precision. */
export const shown = (id: GaugeId, value: number): number => Number(written(id, value));

/** A figure at its gauge's precision, without its unit. */
export function say(id: GaugeId, value: number | null | undefined): string {
  if (value === null || value === undefined) return '–';
  const { digits } = GAUGES[id];
  const text = written(id, value);
  return Number(text) === 0 ? (0).toFixed(digits) : text.replace('-', '−');
}

export function sayWithUnit(id: GaugeId, value: number | null): string {
  const { unit } = GAUGES[id];
  if (value === null || unit === '') return say(id, value);
  return `${say(id, value)}${unit === '%' ? '' : ' '}${unit}`;
}

/** A gauge's name inside a sentence. */
export const inSentence = (id: GaugeId): string => uncapital(GAUGES[id].name);

/** The edge of a band: 0.50, 8.0 and 40, with no more noughts than it is spoken with. */
export const sayEdge = (id: GaugeId, value: number): string => say(id, value).replace(/^([1-9]\.\d)0$/, '$1').replace(/^(\d{2,})\.0+$/, '$1');

export const sayEdgeWithUnit = (id: GaugeId, value: number): string => sayWithUnit(id, value).replace(say(id, value), sayEdge(id, value));
