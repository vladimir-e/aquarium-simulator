import type { ReadingId } from '../../readings/index.js';
import { GAUGES, bandedBy, type GaugeId } from '../bands/gauges.js';
import type { CauseName, Stock, ToldCause } from '../run/hour.js';

/** Where in or about the tank a flow comes from or goes to. */
export type PlaceId =
  | 'animals'
  | 'plants'
  | 'bed'
  | 'glass'
  | 'filter'
  | 'air'
  | 'rim'
  | 'heater'
  | 'room'
  | 'wood'
  | 'stone'
  | 'diffuser'
  | 'water';

/** The first of its places the tank has. */
export type End = readonly PlaceId[] | { vessel: GaugeId };

export type FlowSide = 'feeds' | 'drains';

export interface FlowSpec {
  id: string;
  /** Who moves it and what they do, about a figure: "the fish breathed out 0.98 mg". Words in braces are the tank's own. */
  who: string;
  did: string;
  /** What follows the figure. */
  how?: string;
  /** The words beside its figure, where the place alone does not tell. */
  tag?: string;
  stock: Stock;
  side: FlowSide;
  /** The causes it gathers, each with a part or for all of its parts. */
  of: readonly (ToldCause | CauseName)[];
  from: End;
  to: End;
  /** A stock the same transfers move from the other side: what leaves nitrite arrives as nitrate. */
  also?: { stock: Stock; side: FlowSide; did: string };
  /** How far it bows to its left as it runs, of its length. */
  bow?: number;
  /** How far across from its vessel a place with no spot of its own is taken, of the tank's width. */
  aside?: number;
  /** Beside what the lens follows: drawn in ink. */
  isInk?: true;
  /** Done in one go, and no rate. */
  isOnce?: true;
  /** Counted and told, and no ribbon drawn for it. */
  isQuiet?: true;
}

export interface VesselSpec {
  id: GaugeId;
  stock?: Stock;
  /** Across from the tank's middle and up from its floor, of its glass. */
  at: readonly [across: number, up: number];
  /** Over the filter instead, where that stands beside the tank. */
  overFilter?: true;
  /** Where it makes room for one the filter does not carry off. */
  crowded?: readonly [across: number, up: number];
  large?: true;
  /** Where its gauge's own name does not do under a glass. */
  name?: string;
  /** Drawn only while it is out of its band: its leaders tell it otherwise. */
  onlyOut?: true;
  /** The one arrangement it is drawn in, where that is not both: the small tank has no names, so there a lens keeps to the figure it is known by. */
  only?: 'small' | 'large';
}

export type LeaderId = 'filterBacteria' | 'glassBacteria' | 'rot' | 'wood' | 'filterFlow' | 'plantLight' | 'algae' | 'species';

export interface Lens {
  name: string;
  /** Every reading the engine records that belongs to it, in the order they are read in: the one its trace follows first. */
  readings: readonly ReadingId[];
  vessels: readonly VesselSpec[];
  flows: readonly FlowSpec[];
  leaders: readonly LeaderId[];
  /** Flows followed into each vessel and out of it; what is left of a side is told, not drawn. */
  most: number;
  /** Whether each figure has the sign of what it does to its vessel. */
  isSigned?: true;
  /** The first of these the tank has a figure for is its row on the recorder. */
  trace: readonly { gauge: GaugeId; label: string; unit?: string }[];
}

const TO_PLANTS: readonly PlaceId[] = ['plants', 'glass'];
const BY_FILTER: readonly PlaceId[] = ['filter', 'glass'];
const ANIMALS_BREATHE = ['fish-respiration', 'fish-digestion', 'fish-broods', 'colony-respiration', 'colony-digestion'] as const satisfies readonly ToldCause[];

const changed = (stock: Stock): FlowSpec[] => [
  { id: `${stock}-brought`, who: 'the keeper', did: 'added', tag: 'the keeper', stock, side: 'feeds', of: ['keeper'], from: ['rim'], to: { vessel: gaugeOf(stock) }, isOnce: true },
  { id: `${stock}-changed`, who: 'the keeper', did: 'took out', tag: 'changed out', stock, side: 'drains', of: ['keeper'], from: { vessel: gaugeOf(stock) }, to: ['rim'], isOnce: true },
  { id: `${stock}-given`, who: 'your hands', did: 'added', tag: 'your hands', stock, side: 'feeds', of: ['hand'], from: ['rim'], to: { vessel: gaugeOf(stock) }, isOnce: true },
  { id: `${stock}-taken`, who: 'your hands', did: 'took out', tag: 'your hands', stock, side: 'drains', of: ['hand'], from: { vessel: gaugeOf(stock) }, to: ['rim'], isOnce: true },
];

const quietly = (flows: FlowSpec[]): FlowSpec[] => flows.map((flow) => ({ ...flow, isQuiet: true }));

const GAUGE_OF = {
  temperature: 'temperature',
  water: 'level',
  oxygen: 'oxygen',
  co2: 'co2',
  ammonia: 'ammonia',
  nitrite: 'nitrite',
  nitrate: 'nitrate',
  phosphate: 'phosphate',
  potassium: 'potassium',
  iron: 'iron',
  kh: 'kh',
  gh: 'gh',
  food: 'food',
  waste: 'waste',
  carrion: 'bodies',
  mulm: 'mulm',
  debris: 'debris',
} as const satisfies Record<Stock, GaugeId>;

function gaugeOf(stock: Stock): GaugeId {
  return GAUGE_OF[stock];
}

/** The ledger behind a figure: its own, or for free ammonia that of all of it. */
export const stockOf = (gauge: GaugeId): Stock | null =>
  gauge === 'freeAmmonia' ? 'ammonia' : ((Object.keys(GAUGE_OF) as Stock[]).find((stock) => GAUGE_OF[stock] === gauge) ?? null);

const plantFood = (stock: 'phosphate' | 'potassium' | 'iron', bow: number): FlowSpec[] => [
  { id: `${stock}-gills`, who: 'the {animals}', did: 'added', stock, side: 'feeds', of: ['gill-excretion'], from: ['animals'], to: { vessel: stock }, bow, isQuiet: true },
  { id: `${stock}-rot`, who: 'rot', did: 'added', tag: 'rot', stock, side: 'feeds', of: ['decomposition'], from: ['bed'], to: { vessel: stock }, isQuiet: true },
  { id: `${stock}-bed`, who: 'the bed', did: 'gave up', tag: 'out of the bed', stock, side: 'feeds', of: ['substrate-leak', 'substrate-binding'], from: ['bed'], to: { vessel: stock }, isQuiet: true },
  { id: `${stock}-dosed`, who: 'the doser', did: 'added', tag: 'dosed', stock, side: 'feeds', of: ['auto-doser'], from: ['rim'], to: { vessel: stock }, isQuiet: true },
  { id: `${stock}-eaten`, who: 'the {greens}', did: 'took', stock, side: 'drains', of: ['uptake'], from: { vessel: stock }, to: ['plants'], bow: -bow },
  { id: `${stock}-bound`, who: 'the bed', did: 'took in', tag: 'into the bed', stock, side: 'drains', of: ['substrate-binding'], from: { vessel: stock }, to: ['bed'], bow: -bow, isQuiet: true },
  ...quietly(changed(stock)),
];

export const LENSES = {
  cycle: {
    name: 'Cycle',
    readings: ['no2', 'tan', 'nh3', 'no3', 'aob', 'nitrosomonas', 'comammox', 'media_aob', 'nob', 'media_nob', 'waste', 'bodies', 'mulm', 'debris', 'rotting'],
    vessels: [
      { id: 'ammonia', stock: 'ammonia', at: [-0.13, 0.81] },
      { id: 'nitrite', stock: 'nitrite', at: [0.35, 0.78], overFilter: true, large: true },
      { id: 'nitrate', stock: 'nitrate', at: [0.18, 0.69], crowded: [0.12, 0.52] },
    ],
    flows: [
      { id: 'gills', who: 'the {animals}', did: 'breathed out', stock: 'ammonia', side: 'feeds', of: ['gill-excretion'], from: ['animals'], to: { vessel: 'ammonia' }, bow: 0.18 },
      { id: 'rot', who: 'rot', did: 'added', tag: 'rot', stock: 'ammonia', side: 'feeds', of: ['decomposition'], from: ['bed'], to: { vessel: 'ammonia' }, bow: -0.12 },
      { id: 'ammonia-filter', who: 'bacteria in the filter', did: 'took', stock: 'ammonia', side: 'drains', of: ['nitrogen-cycle-aob/media'], from: { vessel: 'ammonia' }, to: ['filter'], bow: 0.2 },
      { id: 'ammonia-glass', who: 'bacteria on the glass', did: 'took', stock: 'ammonia', side: 'drains', of: ['nitrogen-cycle-aob/surface'], from: { vessel: 'ammonia' }, to: ['glass'], bow: -0.22 },
      { id: 'ammonia-bed', who: 'bacteria in the bed', did: 'took', stock: 'ammonia', side: 'drains', of: ['nitrogen-cycle-aob/bed'], from: { vessel: 'ammonia' }, to: ['bed'], bow: 0.2 },
      { id: 'ammonia-plants', who: 'the {greens}', did: 'took', stock: 'ammonia', side: 'drains', of: ['uptake'], from: { vessel: 'ammonia' }, to: TO_PLANTS, bow: 0.14 },
      { id: 'nitrite-made', who: 'bacteria', did: 'made', how: 'out of ammonia', tag: 'in', stock: 'nitrite', side: 'feeds', of: ['nitrogen-cycle-aob'], from: BY_FILTER, to: { vessel: 'nitrite' } },
      { id: 'nitrite-cleared', who: 'the bacteria that clear nitrite', did: 'took out', tag: 'out', stock: 'nitrite', side: 'drains', of: ['nitrogen-cycle-nob', 'nitrogen-cycle-comammox'], from: { vessel: 'nitrite' }, to: { vessel: 'nitrate' }, also: { stock: 'nitrate', side: 'feeds', did: 'made' }, bow: -0.2 },
      { id: 'nitrate-bed', who: 'the bed', did: 'leaked', tag: 'out of the bed', stock: 'nitrate', side: 'feeds', of: ['substrate-leak'], from: ['bed'], to: { vessel: 'nitrate' }, bow: 0.1 },
      { id: 'nitrate-dosed', who: 'the doser', did: 'added', tag: 'dosed', stock: 'nitrate', side: 'feeds', of: ['auto-doser'], from: ['rim'], to: { vessel: 'nitrate' } },
      { id: 'nitrate-plants', who: 'the {greens}', did: 'took', stock: 'nitrate', side: 'drains', of: ['uptake'], from: { vessel: 'nitrate' }, to: TO_PLANTS, bow: -0.1 },
      ...changed('ammonia'),
      ...changed('nitrite'),
      ...changed('nitrate'),
    ],
    leaders: ['filterBacteria', 'glassBacteria', 'rot'],
    most: 2,
    trace: [{ gauge: 'nitrite', label: 'NO₂' }],
  },
  breath: {
    name: 'Breath',
    readings: ['o2', 'co2'],
    vessels: [
      { id: 'oxygen', stock: 'oxygen', at: [-0.15, 0.8], large: true },
      { id: 'co2', stock: 'co2', at: [-0.35, 0.56] },
    ],
    flows: [
      { id: 'leaves', who: 'the {greens}', did: 'made', stock: 'oxygen', side: 'feeds', of: ['photosynthesis', 'spores'], from: TO_PLANTS, to: { vessel: 'oxygen' }, bow: -0.2 },
      { id: 'air-in', who: 'the surface', did: 'let in', tag: 'from the air', stock: 'oxygen', side: 'feeds', of: ['gas-exchange-o2', 'evaporation'], from: ['air'], to: { vessel: 'oxygen' }, bow: -0.2 },
      { id: 'air-out', who: 'the surface', did: 'let out', tag: 'to the air', stock: 'oxygen', side: 'drains', of: ['gas-exchange-o2'], from: { vessel: 'oxygen' }, to: ['air'], bow: 0.2 },
      { id: 'animals-breathe', who: 'the {animals}', did: 'breathed', stock: 'oxygen', side: 'drains', of: ANIMALS_BREATHE, from: { vessel: 'oxygen' }, to: ['animals'], bow: 0.18 },
      { id: 'plants-breathe', who: 'the {greens}', did: 'breathed', stock: 'oxygen', side: 'drains', of: ['respiration'], from: { vessel: 'oxygen' }, to: TO_PLANTS, bow: 0.12 },
      { id: 'rot-breathes', who: 'rot and bacteria', did: 'used', tag: 'rot and bacteria', stock: 'oxygen', side: 'drains', of: ['decomposition', 'airless-rot', 'nitrogen-cycle-aob', 'nitrogen-cycle-comammox', 'nitrogen-cycle-nob'], from: { vessel: 'oxygen' }, to: ['bed'], bow: -0.1, aside: 0.13 },
      { id: 'co2-animals', who: 'the {animals}', did: 'breathed out', stock: 'co2', side: 'feeds', of: ANIMALS_BREATHE, from: ['animals'], to: { vessel: 'co2' }, bow: 0.2, isInk: true },
      { id: 'co2-plants', who: 'the {greens}', did: 'breathed out', stock: 'co2', side: 'feeds', of: ['respiration'], from: TO_PLANTS, to: { vessel: 'co2' }, bow: 0.14, isInk: true },
      { id: 'co2-rot', who: 'rot', did: 'gave off', tag: 'rot', stock: 'co2', side: 'feeds', of: ['decomposition'], from: ['bed'], to: { vessel: 'co2' }, bow: 0.12, isInk: true },
      { id: 'co2-in', who: 'the surface', did: 'let in', tag: 'from the air', stock: 'co2', side: 'feeds', of: ['gas-exchange-co2', 'evaporation'], from: ['air'], to: { vessel: 'co2' }, bow: -0.16, aside: -0.09, isInk: true },
      { id: 'co2-injected', who: 'the CO₂ system', did: 'added', tag: 'injected', stock: 'co2', side: 'feeds', of: ['co2-generator'], from: ['diffuser'], to: { vessel: 'co2' }, bow: 0.2, isInk: true },
      { id: 'co2-freed', who: 'the water’s carbonate', did: 'gave up', tag: 'carbonate', stock: 'co2', side: 'feeds', of: ['bicarbonate', 'calcite'], from: ['water'], to: { vessel: 'co2' }, isInk: true, isQuiet: true },
      { id: 'co2-leaves', who: 'the {greens}', did: 'took', stock: 'co2', side: 'drains', of: ['photosynthesis', 'spores'], from: { vessel: 'co2' }, to: TO_PLANTS, bow: 0.18, isInk: true },
      { id: 'co2-out', who: 'the surface', did: 'let out', tag: 'to the air', stock: 'co2', side: 'drains', of: ['gas-exchange-co2'], from: { vessel: 'co2' }, to: ['air'], bow: 0.16, aside: -0.09, isInk: true },
      { id: 'co2-bound', who: 'the water’s carbonate', did: 'took up', tag: 'carbonate', stock: 'co2', side: 'drains', of: ['bicarbonate', 'calcite'], from: { vessel: 'co2' }, to: ['water'], isInk: true, isQuiet: true },
      ...changed('oxygen'),
      ...changed('co2').map((flow): FlowSpec => ({ ...flow, isInk: true })),
    ],
    leaders: [],
    most: 2,
    isSigned: true,
    trace: [{ gauge: 'oxygen', label: 'O₂' }],
  },
  buffer: {
    name: 'Buffer',
    readings: ['ph', 'kh', 'gh'],
    vessels: [
      { id: 'ph', at: [0.08, 0.76], large: true },
      { id: 'kh', stock: 'kh', at: [-0.27, 0.73], name: 'Carbonate, KH' },
      { id: 'gh', stock: 'gh', at: [-0.25, 0.35], name: 'Hardness, GH' },
      { id: 'soilReserve', at: [0.3, 0.2] },
    ],
    flows: [
      { id: 'kh-animals', who: 'ammonia from the {animals}', did: 'added', stock: 'kh', side: 'feeds', of: ['gill-excretion'], from: ['animals'], to: { vessel: 'kh' }, bow: 0.2 },
      { id: 'kh-rot', who: 'rot', did: 'added', tag: 'rot', stock: 'kh', side: 'feeds', of: ['decomposition'], from: ['bed'], to: { vessel: 'kh' }, bow: -0.1 },
      { id: 'kh-plants', who: 'the {greens}, feeding on nitrate,', did: 'added', tag: 'plants taking nitrate', stock: 'kh', side: 'feeds', of: ['uptake'], from: TO_PLANTS, to: { vessel: 'kh' }, bow: 0.16 },
      { id: 'kh-given', who: 'the soil', did: 'gave up', tag: 'out of the soil', stock: 'kh', side: 'feeds', of: ['substrate-buffer'], from: ['bed'], to: { vessel: 'kh' }, bow: -0.1 },
      { id: 'kh-stone', who: 'limestone', did: 'added', tag: 'limestone', stock: 'kh', side: 'feeds', of: ['calcite'], from: ['stone', 'water'], to: { vessel: 'kh' }, bow: 0.12 },
      { id: 'kh-cycle', who: 'acid from the bacteria', did: 'took', tag: 'acid from the cycle', stock: 'kh', side: 'drains', of: ['nitrogen-cycle-aob'], from: { vessel: 'kh' }, to: BY_FILTER, bow: 0.22 },
      { id: 'kh-wood', who: 'tannins from the driftwood', did: 'took', tag: 'tannins', stock: 'kh', side: 'drains', of: ['driftwood-acid'], from: { vessel: 'kh' }, to: ['wood', 'water'], bow: 0.12 },
      { id: 'kh-soil', who: 'the soil', did: 'took', tag: 'into the soil', stock: 'kh', side: 'drains', of: ['substrate-buffer'], from: { vessel: 'kh' }, to: ['bed'], bow: 0.12 },
      { id: 'gh-given', who: 'the soil', did: 'gave up', tag: 'out of the soil', stock: 'gh', side: 'feeds', of: ['substrate-buffer'], from: ['bed'], to: { vessel: 'gh' }, isQuiet: true },
      { id: 'gh-stone', who: 'limestone', did: 'added', tag: 'limestone', stock: 'gh', side: 'feeds', of: ['calcite'], from: ['stone', 'water'], to: { vessel: 'gh' }, bow: -0.12, isQuiet: true },
      { id: 'gh-plants', who: 'the {greens}', did: 'took', stock: 'gh', side: 'drains', of: ['uptake'], from: { vessel: 'gh' }, to: TO_PLANTS, bow: 0.12, isQuiet: true },
      { id: 'gh-soil', who: 'the soil', did: 'took', tag: 'into the soil', stock: 'gh', side: 'drains', of: ['substrate-buffer'], from: { vessel: 'gh' }, to: ['bed'], isQuiet: true },
      ...changed('kh'),
      ...quietly(changed('gh')),
    ],
    leaders: ['wood'],
    most: 2,
    isSigned: true,
    trace: [{ gauge: 'ph', label: 'pH' }],
  },
  water: {
    name: 'Water',
    readings: ['temp', 'level', 'filter_flow'],
    vessels: [
      { id: 'temperature', stock: 'temperature', at: [0.04, 0.76], large: true },
      { id: 'level', stock: 'water', at: [-0.27, 0.68], name: 'Level' },
    ],
    flows: [
      { id: 'heated', who: 'the heater', did: 'added', stock: 'temperature', side: 'feeds', of: ['heater'], from: ['heater', 'water'], to: { vessel: 'temperature' }, bow: 0.16 },
      { id: 'warmed', who: 'the room', did: 'added', tag: 'from the room', stock: 'temperature', side: 'feeds', of: ['temperature-drift'], from: ['room'], to: { vessel: 'temperature' }, bow: 0.3, isInk: true },
      { id: 'cooled', who: 'the room', did: 'took', tag: 'to the room', stock: 'temperature', side: 'drains', of: ['temperature-drift'], from: { vessel: 'temperature' }, to: ['room'], bow: 0.3, isInk: true },
      { id: 'vapour', who: 'evaporation', did: 'took', tag: 'vapour', stock: 'water', side: 'drains', of: ['evaporation'], from: { vessel: 'level' }, to: ['air'], bow: 0.2, aside: 0.12 },
      { id: 'topped-off', who: 'the top-off', did: 'added', tag: 'topped off', stock: 'water', side: 'feeds', of: ['ato'], from: ['rim'], to: { vessel: 'level' } },
      ...changed('temperature'),
      ...changed('water'),
    ],
    leaders: ['filterFlow'],
    most: 2,
    isSigned: true,
    trace: [{ gauge: 'temperature', label: 'Temp' }],
  },
  light: {
    name: 'Light',
    readings: ['light', 'floor_par', 'cover', 'shade', 'po4', 'k', 'fe', 'green_water', 'film'],
    vessels: [
      { id: 'light', at: [-0.08, 0.76], large: true, only: 'small' },
      { id: 'phosphate', stock: 'phosphate', at: [-0.3, 0.66], only: 'large' },
      { id: 'potassium', stock: 'potassium', at: [-0.06, 0.74], only: 'large' },
      { id: 'iron', stock: 'iron', at: [0.3, 0.7], only: 'large' },
    ],
    flows: [...plantFood('phosphate', 0.16), ...plantFood('potassium', 0.12), ...plantFood('iron', -0.12)],
    leaders: ['algae', 'plantLight'],
    most: 1,
    trace: [{ gauge: 'light', label: 'PAR', unit: 'at the bed' }],
  },
  life: {
    name: 'Life',
    readings: [
      'fish_health',
      'fish_reserve',
      'food',
      'fish',
      'fry',
      'animals_died',
      'fish_mass',
      'pest_snail_mass',
      'pest_snail_condition',
      'nerite_mass',
      'nerite_condition',
      'cherry_shrimp_mass',
      'cherry_shrimp_condition',
      'amano_shrimp_mass',
      'amano_shrimp_condition',
      'plant_cond',
      'plants',
      'plant_size',
      'plants_died',
    ],
    vessels: [
      { id: 'food', stock: 'food', at: [-0.34, 0.82], name: 'Food' },
      { id: 'weakestFish', at: [-0.1, 0.82], onlyOut: true },
      { id: 'crawlerCondition', at: [0.12, 0.82], name: 'Snails, shrimp', onlyOut: true },
      { id: 'weakestPlant', at: [0.33, 0.78], onlyOut: true },
    ],
    flows: [
      { id: 'fed', who: 'the keeper', did: 'fed', tag: 'fed', stock: 'food', side: 'feeds', of: ['keeper', 'auto-feeder'], from: ['rim'], to: { vessel: 'food' }, isOnce: true },
      { id: 'food-given', who: 'your hands', did: 'fed', tag: 'your hands', stock: 'food', side: 'feeds', of: ['hand'], from: ['rim'], to: { vessel: 'food' }, isOnce: true },
      { id: 'eaten', who: 'the {animals}', did: 'ate', tag: 'eaten', stock: 'food', side: 'drains', of: ['feeding'], from: { vessel: 'food' }, to: ['animals'], bow: 0.16 },
      { id: 'left', who: 'the bed and the filter', did: 'caught', tag: 'left to rot', stock: 'food', side: 'drains', of: ['decomposition', 'settling', 'filter'], from: { vessel: 'food' }, to: ['bed'], bow: 0.14 },
    ],
    leaders: ['species'],
    most: 2,
    trace: [
      { gauge: 'fishCondition', label: 'Fish', unit: 'average' },
      { gauge: 'crawlerCondition', label: 'Crew', unit: 'condition' },
      { gauge: 'plantCondition', label: 'Plants', unit: 'average' },
    ],
  },
} as const satisfies Record<string, Lens>;

export type LensId = keyof typeof LENSES;
export const LENS_IDS = Object.keys(LENSES) as LensId[];
export const lensOf = (id: LensId): Lens => LENSES[id];

/** The lens a banded figure is read in. */
export function lensFor(gauge: GaugeId): LensId {
  const reading = bandedBy(GAUGES[gauge])!;
  return LENS_IDS.find((id) => lensOf(id).readings.includes(reading))!;
}
