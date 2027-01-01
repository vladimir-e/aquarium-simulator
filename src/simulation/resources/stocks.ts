/**
 * Every stock a tank holds, each declared once. The keys and their types, where
 * a transfer lands and what bounds it, which pools rot, what the ledger and the
 * readings call it, and the shape of the state that holds it all follow from
 * its record here.
 */

import { MW_NO2, MW_NO3, NO3_TO_NH3_MASS_RATIO } from '../core/chemistry.js';
import type { Nutrient } from '../core/nutrients.js';
import { NO_ORGANICS, type Organics } from '../core/organics.js';
import { COLONY_KEYS, HABITATS, NITRIFIERS, type ColonyKey, type Habitat, type Nitrifier } from './colonies.js';
import { getDgh, getDkh, getPpm, kitDkh } from './helpers.js';

/** Where a tank keeps its stocks: with the water, in the bed, among the nutrients the bed holds, in the filter, and in the pieces of wood. */
type Place = 'water' | 'bed' | 'bedNutrients' | 'filter' | 'wood';

export interface StockRecord {
  name: string;
  unit: string;
  /** What no transfer takes it past. `capacity` is the tank's own, in litres. */
  bounds: { min: number; max: number | 'capacity' };
  at: Place;
  /** What its place keeps it under, where that is not the stock's own key. */
  field?: string;
  /** Organic matter, moved with its content: hanging in the water to settle or be strained out, lying where it rots, or rotted already. */
  organic?: 'suspended' | 'lying' | 'rotted';
  /** The nutrient it carries, and the mg of it that carry one mg of that: nitrogen counts as the nitrate it ends up as. */
  nutrient?: { of: Nutrient; per: number };
  /** A mass dissolved in the water, which leaves with its share of it. */
  isDissolved?: true;
  /** What is counted: what it holds, unless it is the room left for what it takes up, which falls as it fills. */
  counts?: 'room';
  /** As a test kit or a scale shows it. */
  format: (held: number, waterLiters?: number) => string;
}

const UP_FROM_NOTHING = { min: 0, max: Infinity } as const;

const inUnits =
  (digits: number, unit: string): StockRecord['format'] =>
  (held) =>
    `${held.toFixed(digits)}${unit}`;

/** mg dissolved in the water, read as ppm. */
const solute = <const N extends string>(name: N, digits: number) =>
  ({
    name,
    unit: 'mg',
    bounds: UP_FROM_NOTHING,
    at: 'water',
    isDissolved: true,
    format: (mg: number, liters = 0): string => `${getPpm(mg, liters).toFixed(digits)} ppm`,
  }) as const;

const gas = <const N extends string>(name: N) =>
  ({ name, unit: 'mg/L', bounds: UP_FROM_NOTHING, at: 'water', format: inUnits(1, ' mg/L') }) as const;

const organics = <const N extends string>(name: N) => ({ name, unit: 'g', bounds: UP_FROM_NOTHING, format: inUnits(2, 'g') }) as const;

/** mg of a nutrient in the bed. */
const bedStore = <const N extends Nutrient>(nutrient: N, name: string) =>
  ({
    name,
    unit: 'mg',
    bounds: UP_FROM_NOTHING,
    at: 'bedNutrients',
    field: nutrient,
    nutrient: { of: nutrient, per: 1 },
    format: inUnits(0, ' mg'),
  }) as const;

const KIND_NAMES: Record<Nitrifier, string> = { nitrosomonas: 'Nitrosomonas', comammox: 'comammox', nob: 'NOB' };
const HABITAT_NAMES: Record<Habitat, string> = { surface: 'on the glass', bed: 'in the bed', media: 'on media' };

const colony = (kind: Nitrifier, habitat: Habitat) =>
  ({
    name: `${KIND_NAMES[kind]} ${HABITAT_NAMES[habitat]}`,
    unit: 'units',
    bounds: UP_FROM_NOTHING,
    at: 'water',
    format: inUnits(0, ' units'),
  }) as const;

const COLONIES = Object.fromEntries(
  HABITATS.flatMap((habitat) => NITRIFIERS.map((kind) => [COLONY_KEYS[habitat][kind], colony(kind, habitat)]))
) as Record<ColonyKey, ReturnType<typeof colony>>;

export const STOCKS = {
  water: { name: 'water', unit: 'L', bounds: { min: 0, max: 'capacity' }, at: 'water', format: inUnits(1, 'L') },
  temperature: { name: 'temp', unit: '°C', bounds: { min: 0, max: 50 }, at: 'water', format: inUnits(1, '°C') },

  /** Food standing in the water, at the recipe it was fed at. */
  food: { ...organics('food'), at: 'water', organic: 'suspended' },
  /** Droppings and shed tissue standing in the water. */
  waste: { ...organics('waste'), at: 'water', organic: 'suspended' },
  /** The bodies of the dead, whole until they rot, are eaten or are taken out. */
  carrion: { ...organics('bodies'), at: 'water', organic: 'lying' },
  /** What airless rot has left dissolved in the water, as the mg of oxygen it has yet to take. */
  oxygenOwed: { ...solute('oxygen owed', 2), format: inUnits(2, ' mg') },

  /** NH₃ and NH₄⁺ together, as NH₃. */
  ammonia: { ...solute('NH₃+NH₄ total', 3), nutrient: { of: 'nitrate', per: NO3_TO_NH3_MASS_RATIO } },
  nitrite: { ...solute('NO₂', 3), nutrient: { of: 'nitrate', per: MW_NO2 / MW_NO3 } },
  nitrate: { ...solute('NO₃', 1), nutrient: { of: 'nitrate', per: 1 } },
  phosphate: { ...solute('PO₄', 2), nutrient: { of: 'phosphate', per: 1 } },
  potassium: { ...solute('K', 1), nutrient: { of: 'potassium', per: 1 } },
  /** Iron, standing for every micronutrient. */
  iron: { ...solute('Fe', 2), nutrient: { of: 'iron', per: 1 } },

  oxygen: gas('O₂'),
  /** The free CO₂ alone: what is bound as carbonate is read off it and the KH. */
  co2: gas('CO₂'),
  /** Alkalinity as mg of CaCO₃, signed so acid is never lost: water that has taken more than its carbonate could spend holds the rest as free protons. */
  kh: { ...solute('KH', 1), bounds: { min: -Infinity, max: Infinity }, format: (mg, liters = 0) => `${kitDkh(getDkh(mg, liters)).toFixed(1)} dKH` },
  /** Calcium and magnesium as mg of CaCO₃. */
  gh: { ...solute('GH', 1), format: (mg, liters = 0) => `${getDgh(mg, liters).toFixed(1)} dGH` },

  ...COLONIES,

  /** What has settled into the bed: filled by food and waste, drained by its rot. */
  mulm: { ...organics('mulm'), at: 'bed', field: 'organicReserve', organic: 'lying' },
  /** Filled by root tabs, drained by roots and the leak. */
  bedNitrate: bedStore('nitrate', 'NO₃ in the bed'),
  /** Traded with the water by the bed's sites. */
  bedPhosphate: bedStore('phosphate', 'PO₄ in the bed'),
  bedPotassium: bedStore('potassium', 'K in the bed'),
  /** Rusts out of the water, and dissolves back without oxygen. */
  bedIron: bedStore('iron', 'Fe in the bed'),
  /** Hardness the bed can still take up, mg of CaCO₃: spent as it loads, regained as it gives some back. */
  khReserve: { name: 'hardness the bed has room for', unit: 'mg', bounds: UP_FROM_NOTHING, at: 'bed', counts: 'room', format: inUnits(0, ' mg') },

  /** What the filter's media have trapped, rotting where it sits. */
  debris: { ...organics('filter debris'), at: 'filter', organic: 'lying' },
  /** What has rotted airless in the filter and no flow has carried out yet: all its carbon owes its oxygen. */
  septic: { ...organics('septic debris'), at: 'filter', organic: 'rotted' },

  /** The acid left in the driftwood, as the mg of CaCO₃ it can neutralise. Every piece gives it up at one pace. */
  tannins: { name: 'tannins in the wood', unit: 'mg', bounds: UP_FROM_NOTHING, at: 'wood', format: inUnits(0, ' mg') },
} as const satisfies Record<string, StockRecord>;

type Records = typeof STOCKS;
export type StockKey = keyof Records;
type StocksWith<R> = { [K in StockKey]: Records[K] extends R ? K : never }[StockKey];

const stocksWith = <R>(has: (record: StockRecord) => boolean): readonly StocksWith<R>[] =>
  (Object.keys(STOCKS) as StockKey[]).filter((stock) => has(STOCKS[stock])) as StocksWith<R>[];

export const STOCK_KEYS = Object.keys(STOCKS) as readonly StockKey[];

/** All organic matter outside the living: it moves by organics, so its grams never move without their content. */
export type OrganicStock = StocksWith<{ organic: string }>;
export type ScalarStock = Exclude<StockKey, OrganicStock>;

export const isOrganicStock = (stock: StockKey): stock is OrganicStock => 'organic' in STOCKS[stock];

/** Every pool that rots. */
export type OrganicPool = StocksWith<{ organic: 'suspended' | 'lying' }>;
export const ORGANIC_POOLS = stocksWith<{ organic: 'suspended' | 'lying' }>(({ organic }) => organic === 'suspended' || organic === 'lying');

/** What hangs in the water, to settle or be strained out of it. */
export type SuspendedPool = StocksWith<{ organic: 'suspended' }>;
export const SUSPENDED_POOLS = stocksWith<{ organic: 'suspended' }>(({ organic }) => organic === 'suspended');

export const mapPools = <T>(value: (pool: OrganicPool) => T): Record<OrganicPool, T> =>
  Object.fromEntries(ORGANIC_POOLS.map((pool) => [pool, value(pool)])) as Record<OrganicPool, T>;

/** What leaves with the water. */
export const DISSOLVED_STOCKS = stocksWith<{ isDissolved: true }>(({ isDissolved }) => isDissolved === true);

/** The stock the bed keeps of each nutrient. */
export type BedNutrientKey = StocksWith<{ at: 'bedNutrients' }>;
export const BED_NUTRIENT_KEYS = stocksWith<{ at: 'bedNutrients' }>(({ at }) => at === 'bedNutrients');

/** What a stock holds: organic matter with its content, or an amount in its unit. */
export type Held<K extends StockKey = StockKey> = K extends OrganicStock ? Organics : number;

type FieldOf<K extends StockKey> = Records[K] extends { field: infer F extends string } ? F : K;

/** The stocks one place keeps, by the names it keeps them under. */
export type KeptIn<P extends Place> = {
  -readonly [K in StockKey as Records[K]['at'] extends P ? FieldOf<K> : never]: Held<K>;
};

/** A place with nothing in it. */
export function emptyOf<P extends Place>(place: P): KeptIn<P> {
  const kept = STOCK_KEYS.map((stock): [StockKey, StockRecord] => [stock, STOCKS[stock]]).filter(([, { at }]) => at === place);
  return Object.fromEntries(kept.map(([stock, { field = stock, organic }]) => [field, organic ? NO_ORGANICS : 0])) as KeptIn<P>;
}
