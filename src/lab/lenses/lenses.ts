import type { ReadingId } from '../../readings/index.js';
import { GAUGES, bandedBy, type GaugeId } from '../bands/gauges.js';
import type { Stock } from '../tank/hour.js';

/** Where in or about the tank a flow comes from or goes to. */
export type PlaceId =
  | 'animals'
  | 'plants'
  | 'bed'
  | 'glass'
  | 'filter'
  | 'surface'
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

export type Side = 'feeds' | 'drains';

export interface FlowSpec {
  id: string;
  /** What moves and by whom, whole. */
  says: string;
  /** The word beside its figure, where the place alone does not tell. */
  tag?: string;
  stock: Stock;
  side: Side;
  /** The causes it gathers, each with a part or for all of its parts. */
  of: readonly string[];
  from: End;
  to: End;
  /** A stock the same transfers move from the other side: what leaves nitrite arrives as nitrate. */
  also?: { stock: Stock; side: Side };
  /** How far it bows to its left as it runs, of its length. */
  bow?: number;
  /** How far across from its vessel a place with no spot of its own is taken, of the tank's width. */
  aside?: number;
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
  /** Where its gauge's own name is too long to hang under a glass. */
  name?: string;
}

export type LeaderId = 'filterBacteria' | 'glassBacteria' | 'ph' | 'wood' | 'filterFlow' | 'daylight' | 'algae' | 'species';

export interface Lens {
  name: string;
  /** Every reading the engine records that belongs to it. */
  readings: readonly ReadingId[];
  vessels: readonly VesselSpec[];
  flows: readonly FlowSpec[];
  leaders: readonly LeaderId[];
  /** Flows followed into each vessel and out of it; what is left of a side is folded into one figure. */
  most: number;
  /** The first of these the tank has a figure for is its row on the recorder. */
  trace: readonly { gauge: GaugeId; label: string; unit?: string }[];
}

const TO_PLANTS: readonly PlaceId[] = ['plants', 'glass'];
const BY_FILTER: readonly PlaceId[] = ['filter', 'glass'];
const ANIMALS_BREATHE = ['fish-respiration', 'fish-digestion', 'fish-broods', 'colony-respiration', 'colony-digestion'];

const changed = (stock: Stock): FlowSpec[] => [
  { id: `${stock}-brought`, says: 'What the keeper brought', tag: 'the keeper', stock, side: 'feeds', of: ['keeper'], from: ['rim'], to: { vessel: gaugeOf(stock) } },
  { id: `${stock}-changed`, says: 'What the keeper took out', tag: 'changed out', stock, side: 'drains', of: ['keeper'], from: { vessel: gaugeOf(stock) }, to: ['rim'] },
  { id: `${stock}-given`, says: 'What your hands brought', tag: 'your hands', stock, side: 'feeds', of: ['hand'], from: ['rim'], to: { vessel: gaugeOf(stock) } },
  { id: `${stock}-taken`, says: 'What your hands took out', tag: 'your hands', stock, side: 'drains', of: ['hand'], from: { vessel: gaugeOf(stock) }, to: ['rim'] },
];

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
  { id: `${stock}-gills`, says: 'Fish, snails and shrimp, at the gills', stock, side: 'feeds', of: ['gill-excretion'], from: ['animals'], to: { vessel: stock }, bow },
  { id: `${stock}-rot`, says: 'Rot', tag: 'rot', stock, side: 'feeds', of: ['decomposition'], from: ['bed'], to: { vessel: stock } },
  { id: `${stock}-bed`, says: 'Out of the bed', tag: 'out of the bed', stock, side: 'feeds', of: ['substrate-leak', 'substrate-binding'], from: ['bed'], to: { vessel: stock } },
  { id: `${stock}-dosed`, says: 'The doser', tag: 'dosed', stock, side: 'feeds', of: ['auto-doser'], from: ['rim'], to: { vessel: stock } },
  { id: `${stock}-eaten`, says: 'Into plants and algae', stock, side: 'drains', of: ['uptake'], from: { vessel: stock }, to: TO_PLANTS, bow: -bow },
  { id: `${stock}-bound`, says: 'Into the bed', tag: 'into the bed', stock, side: 'drains', of: ['substrate-binding'], from: { vessel: stock }, to: ['bed'], bow: -bow },
  ...changed(stock),
];

export const LENSES = {
  cycle: {
    name: 'Cycle',
    readings: ['nh3', 'tan', 'no2', 'no3', 'aob', 'nitrosomonas', 'comammox', 'media_aob', 'nob', 'media_nob', 'waste', 'bodies', 'mulm', 'debris'],
    vessels: [
      { id: 'ammonia', stock: 'ammonia', at: [-0.13, 0.81] },
      { id: 'nitrite', stock: 'nitrite', at: [0.35, 0.78], overFilter: true, large: true },
      { id: 'nitrate', stock: 'nitrate', at: [0.18, 0.69], crowded: [0.12, 0.52] },
    ],
    flows: [
      { id: 'gills', says: 'Fish, snails and shrimp, at the gills', stock: 'ammonia', side: 'feeds', of: ['gill-excretion'], from: ['animals'], to: { vessel: 'ammonia' }, bow: 0.18 },
      { id: 'rot', says: 'Rot in the bed, the water and the filter', tag: 'rot', stock: 'ammonia', side: 'feeds', of: ['decomposition'], from: ['bed'], to: { vessel: 'ammonia' }, bow: -0.12 },
      { id: 'ammonia-filter', says: 'Bacteria in the filter', stock: 'ammonia', side: 'drains', of: ['nitrogen-cycle-aob/media'], from: { vessel: 'ammonia' }, to: ['filter'], bow: 0.2 },
      { id: 'ammonia-glass', says: 'Bacteria on glass and wood', stock: 'ammonia', side: 'drains', of: ['nitrogen-cycle-aob/surface'], from: { vessel: 'ammonia' }, to: ['glass'], bow: -0.22 },
      { id: 'ammonia-bed', says: 'Bacteria in the bed', stock: 'ammonia', side: 'drains', of: ['nitrogen-cycle-aob/bed'], from: { vessel: 'ammonia' }, to: ['bed'], bow: 0.2 },
      { id: 'ammonia-plants', says: 'Into plants and algae', stock: 'ammonia', side: 'drains', of: ['uptake'], from: { vessel: 'ammonia' }, to: TO_PLANTS, bow: 0.14 },
      { id: 'nitrite-made', says: 'Bacteria, out of ammonia', tag: 'in', stock: 'nitrite', side: 'feeds', of: ['nitrogen-cycle-aob'], from: BY_FILTER, to: { vessel: 'nitrite' } },
      { id: 'nitrite-burnt', says: 'Bacteria, out of nitrite into nitrate', tag: 'out', stock: 'nitrite', side: 'drains', of: ['nitrogen-cycle-nob'], from: { vessel: 'nitrite' }, to: { vessel: 'nitrate' }, also: { stock: 'nitrate', side: 'feeds' }, bow: -0.2 },
      { id: 'nitrate-bed', says: 'Leaking out of the bed', tag: 'out of the bed', stock: 'nitrate', side: 'feeds', of: ['substrate-leak'], from: ['bed'], to: { vessel: 'nitrate' }, bow: 0.1 },
      { id: 'nitrate-dosed', says: 'The doser', tag: 'dosed', stock: 'nitrate', side: 'feeds', of: ['auto-doser'], from: ['rim'], to: { vessel: 'nitrate' } },
      { id: 'nitrate-plants', says: 'Into plants and algae', stock: 'nitrate', side: 'drains', of: ['uptake'], from: { vessel: 'nitrate' }, to: TO_PLANTS, bow: -0.1 },
      ...changed('ammonia'),
      ...changed('nitrite'),
      ...changed('nitrate'),
    ],
    leaders: ['filterBacteria', 'glassBacteria'],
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
      { id: 'leaves', says: 'Leaves in the light', stock: 'oxygen', side: 'feeds', of: ['photosynthesis', 'spores'], from: TO_PLANTS, to: { vessel: 'oxygen' }, bow: -0.2 },
      { id: 'air-in', says: 'In from the air', tag: 'from the air', stock: 'oxygen', side: 'feeds', of: ['gas-exchange-o2', 'evaporation'], from: ['air'], to: { vessel: 'oxygen' }, bow: -0.2 },
      { id: 'air-out', says: 'Out to the air', tag: 'to the air', stock: 'oxygen', side: 'drains', of: ['gas-exchange-o2'], from: { vessel: 'oxygen' }, to: ['air'], bow: 0.2 },
      { id: 'animals-breathe', says: 'Fish, snails and shrimp, breathing', stock: 'oxygen', side: 'drains', of: ANIMALS_BREATHE, from: { vessel: 'oxygen' }, to: ['animals'], bow: 0.18 },
      { id: 'plants-breathe', says: 'Plants and algae, breathing', stock: 'oxygen', side: 'drains', of: ['respiration'], from: { vessel: 'oxygen' }, to: TO_PLANTS, bow: 0.12 },
      { id: 'rot-breathes', says: 'Rot and bacteria', tag: 'rot and bacteria', stock: 'oxygen', side: 'drains', of: ['decomposition', 'airless-rot', 'nitrogen-cycle-aob', 'nitrogen-cycle-nob'], from: { vessel: 'oxygen' }, to: ['bed'], bow: -0.1, aside: 0.13 },
      { id: 'co2-animals', says: 'Fish, snails and shrimp, breathing out', stock: 'co2', side: 'feeds', of: ANIMALS_BREATHE, from: ['animals'], to: { vessel: 'co2' }, bow: 0.2 },
      { id: 'co2-plants', says: 'Plants and algae, breathing out', stock: 'co2', side: 'feeds', of: ['respiration'], from: TO_PLANTS, to: { vessel: 'co2' }, bow: 0.14 },
      { id: 'co2-rot', says: 'Rot', tag: 'rot', stock: 'co2', side: 'feeds', of: ['decomposition'], from: ['bed'], to: { vessel: 'co2' }, bow: 0.12 },
      { id: 'co2-in', says: 'In from the air', tag: 'from the air', stock: 'co2', side: 'feeds', of: ['gas-exchange-co2', 'evaporation'], from: ['air'], to: { vessel: 'co2' }, bow: -0.16, aside: -0.09 },
      { id: 'co2-injected', says: 'The injector', tag: 'injected', stock: 'co2', side: 'feeds', of: ['co2-generator'], from: ['diffuser'], to: { vessel: 'co2' }, bow: 0.2 },
      { id: 'co2-freed', says: 'Out of the carbonate', tag: 'carbonate', stock: 'co2', side: 'feeds', of: ['bicarbonate', 'calcite'], from: ['water'], to: { vessel: 'co2' } },
      { id: 'co2-leaves', says: 'Into leaves in the light', stock: 'co2', side: 'drains', of: ['photosynthesis', 'spores'], from: { vessel: 'co2' }, to: TO_PLANTS, bow: 0.18 },
      { id: 'co2-out', says: 'Out to the air', tag: 'to the air', stock: 'co2', side: 'drains', of: ['gas-exchange-co2'], from: { vessel: 'co2' }, to: ['air'], bow: 0.16, aside: -0.09 },
      { id: 'co2-bound', says: 'Into the carbonate', tag: 'carbonate', stock: 'co2', side: 'drains', of: ['bicarbonate', 'calcite'], from: { vessel: 'co2' }, to: ['water'] },
      ...changed('oxygen'),
      ...changed('co2'),
    ],
    leaders: [],
    most: 2,
    trace: [{ gauge: 'oxygen', label: 'O₂' }],
  },
  buffer: {
    name: 'Buffer',
    readings: ['ph', 'kh', 'gh'],
    vessels: [
      { id: 'ph', at: [0.08, 0.76], large: true },
      { id: 'kh', stock: 'kh', at: [-0.27, 0.73] },
      { id: 'gh', stock: 'gh', at: [-0.03, 0.37] },
      { id: 'soilReserve', at: [0.3, 0.2] },
    ],
    flows: [
      { id: 'kh-animals', says: 'Ammonia off the gills of fish, snails and shrimp, which adds carbonate', stock: 'kh', side: 'feeds', of: ['gill-excretion'], from: ['animals'], to: { vessel: 'kh' }, bow: 0.2 },
      { id: 'kh-rot', says: 'Rot', tag: 'rot', stock: 'kh', side: 'feeds', of: ['decomposition'], from: ['bed'], to: { vessel: 'kh' }, bow: -0.1 },
      { id: 'kh-plants', says: 'Plants taking nitrate', tag: 'plants taking nitrate', stock: 'kh', side: 'feeds', of: ['uptake'], from: TO_PLANTS, to: { vessel: 'kh' }, bow: 0.16 },
      { id: 'kh-given', says: 'Out of the soil', tag: 'out of the soil', stock: 'kh', side: 'feeds', of: ['substrate-buffer'], from: ['bed'], to: { vessel: 'kh' }, bow: -0.1 },
      { id: 'kh-stone', says: 'Limestone dissolving', tag: 'limestone', stock: 'kh', side: 'feeds', of: ['calcite'], from: ['stone', 'water'], to: { vessel: 'kh' }, bow: 0.12 },
      { id: 'kh-cycle', says: 'Acid from the bacteria that burn ammonia', tag: 'acid from the cycle', stock: 'kh', side: 'drains', of: ['nitrogen-cycle-aob'], from: { vessel: 'kh' }, to: BY_FILTER, bow: 0.22 },
      { id: 'kh-wood', says: 'Tannins from the driftwood', tag: 'tannins', stock: 'kh', side: 'drains', of: ['driftwood-acid'], from: { vessel: 'kh' }, to: ['wood', 'water'], bow: 0.12 },
      { id: 'kh-soil', says: 'Into the soil', tag: 'into the soil', stock: 'kh', side: 'drains', of: ['substrate-buffer'], from: { vessel: 'kh' }, to: ['bed'], bow: 0.12 },
      { id: 'gh-given', says: 'Out of the soil', tag: 'out of the soil', stock: 'gh', side: 'feeds', of: ['substrate-buffer'], from: ['bed'], to: { vessel: 'gh' } },
      { id: 'gh-stone', says: 'Limestone dissolving', tag: 'limestone', stock: 'gh', side: 'feeds', of: ['calcite'], from: ['stone', 'water'], to: { vessel: 'gh' }, bow: -0.12 },
      { id: 'gh-plants', says: 'Into plants and algae', stock: 'gh', side: 'drains', of: ['uptake'], from: { vessel: 'gh' }, to: TO_PLANTS, bow: 0.12 },
      { id: 'gh-soil', says: 'Into the soil', tag: 'into the soil', stock: 'gh', side: 'drains', of: ['substrate-buffer'], from: { vessel: 'gh' }, to: ['bed'] },
      ...changed('kh'),
      ...changed('gh'),
    ],
    leaders: ['ph', 'wood'],
    most: 2,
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
      { id: 'heated', says: 'The heater', stock: 'temperature', side: 'feeds', of: ['heater'], from: ['heater', 'water'], to: { vessel: 'temperature' }, bow: 0.16 },
      { id: 'warmed', says: 'In from the room', tag: 'from the room', stock: 'temperature', side: 'feeds', of: ['temperature-drift'], from: ['room'], to: { vessel: 'temperature' }, bow: 0.3 },
      { id: 'cooled', says: 'Out to the room', tag: 'to the room', stock: 'temperature', side: 'drains', of: ['temperature-drift'], from: { vessel: 'temperature' }, to: ['room'], bow: 0.3 },
      { id: 'vapour', says: 'Off the surface as vapour', tag: 'vapour', stock: 'water', side: 'drains', of: ['evaporation'], from: { vessel: 'level' }, to: ['air'], bow: 0.2, aside: 0.12 },
      { id: 'topped-off', says: 'The top-off', tag: 'topped off', stock: 'water', side: 'feeds', of: ['ato'], from: ['rim'], to: { vessel: 'level' } },
      ...changed('temperature'),
      ...changed('water'),
    ],
    leaders: ['filterFlow'],
    most: 2,
    trace: [{ gauge: 'temperature', label: 'Temp' }],
  },
  light: {
    name: 'Light',
    readings: ['light', 'floor_par', 'cover', 'shade', 'po4', 'k', 'fe', 'green_water', 'film'],
    vessels: [
      { id: 'phosphate', stock: 'phosphate', at: [-0.3, 0.66] },
      { id: 'potassium', stock: 'potassium', at: [-0.06, 0.74] },
      { id: 'iron', stock: 'iron', at: [0.3, 0.7] },
    ],
    flows: [...plantFood('phosphate', 0.16), ...plantFood('potassium', 0.12), ...plantFood('iron', -0.12)],
    leaders: ['algae', 'daylight'],
    most: 1,
    trace: [{ gauge: 'light', label: 'PAR', unit: 'at the bed' }],
  },
  life: {
    name: 'Life',
    readings: [
      'food',
      'fish',
      'fry',
      'fish_health',
      'fish_mass',
      'fish_reserve',
      'pest_snail_mass',
      'pest_snail_condition',
      'nerite_mass',
      'nerite_condition',
      'cherry_shrimp_mass',
      'cherry_shrimp_condition',
      'amano_shrimp_mass',
      'amano_shrimp_condition',
      'plants',
      'plants_died',
      'plant_size',
      'plant_cond',
    ],
    vessels: [
      { id: 'food', stock: 'food', at: [-0.34, 0.82], name: 'Food' },
      { id: 'weakestFish', at: [-0.1, 0.82] },
      { id: 'crawlerCondition', at: [0.12, 0.82], name: 'Snails, shrimp' },
      { id: 'weakestPlant', at: [0.33, 0.78] },
    ],
    flows: [
      { id: 'fed', says: 'What the keeper fed', tag: 'fed', stock: 'food', side: 'feeds', of: ['keeper', 'auto-feeder'], from: ['rim'], to: { vessel: 'food' } },
      { id: 'food-given', says: 'What your hands fed', tag: 'your hands', stock: 'food', side: 'feeds', of: ['hand'], from: ['rim'], to: { vessel: 'food' } },
      { id: 'eaten', says: 'Eaten', tag: 'eaten', stock: 'food', side: 'drains', of: ['feeding'], from: { vessel: 'food' }, to: ['animals'], bow: 0.16 },
      { id: 'left', says: 'Left to settle and rot', tag: 'left to rot', stock: 'food', side: 'drains', of: ['decomposition', 'settling', 'filter'], from: { vessel: 'food' }, to: ['bed'], bow: 0.14 },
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
