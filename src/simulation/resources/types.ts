/**
 * Resource type definitions for the unified resource model.
 */

import type { Nutrient } from '../core/nutrients.js';
import { sum } from '../core/sum.js';

/**
 * Defines a resource with metadata for formatting, bounds, and display.
 * All resources share this common structure enabling type-safe access
 * and consistent UI display.
 */
export interface ResourceDefinition<TKey extends string = string> {
  /** Unique resource identifier */
  key: TKey;
  /** Display unit (e.g., '°C', 'L', 'g', 'cm²') */
  unit: string;
  /** Physical bounds for clamping */
  bounds: { min: number; max: number };
  /** Initial value when simulation starts */
  defaultValue: number;
  /** Decimal places for display formatting */
  precision: number;
  /** Format value for display with unit. Water param for mass-based resources. */
  format: (value: number, waterLiters?: number) => string;
}

/**
 * Union type of all valid resource keys.
 */
export type ResourceKey =
  | 'water'
  | 'temperature'
  | 'surface'
  | 'flow'
  | 'light'
  | 'food'
  | 'waste'
  | 'carrion'
  | 'mulm'
  | 'debris'
  | 'septic'
  | 'ammonia'
  | 'nitrite'
  | 'nitrate'
  | 'phosphate'
  | 'potassium'
  | 'iron'
  | 'oxygen'
  | 'oxygenOwed'
  | 'co2'
  | 'kh'
  | 'gh'
  | ColonyKey
  | BedKey;

/** The nitrifiers by the work they do: ammonia-oxidising and nitrite-oxidising bacteria. */
export const GUILDS = ['aob', 'nob'] as const;
export type Guild = (typeof GUILDS)[number];

/** The kinds of ammonia oxidiser: the fast one that hands its nitrite on, and the thrifty one that finishes its own. */
export const AMMONIA_OXIDISERS = ['nitrosomonas', 'comammox'] as const;
export type AmmoniaOxidiser = (typeof AMMONIA_OXIDISERS)[number];

/** Every kind of nitrifier, each a population of its own. */
export const NITRIFIERS = [...AMMONIA_OXIDISERS, 'nob'] as const;
export type Nitrifier = (typeof NITRIFIERS)[number];

/** The kinds that make up each guild. */
export const KINDS: Record<Guild, readonly Nitrifier[]> = { aob: AMMONIA_OXIDISERS, nob: ['nob'] };

/** Where nitrifiers live: on the surfaces open to the water, in the bed, and on the filter media. */
export const HABITATS = ['surface', 'bed', 'media'] as const;
export type Habitat = (typeof HABITATS)[number];

/** The stock each kind keeps in each habitat, in units of 10⁶ cells. */
export const COLONY_KEYS = {
  surface: { nitrosomonas: 'surfaceNitrosomonas', comammox: 'surfaceComammox', nob: 'surfaceNob' },
  bed: { nitrosomonas: 'bedNitrosomonas', comammox: 'bedComammox', nob: 'bedNob' },
  media: { nitrosomonas: 'mediaNitrosomonas', comammox: 'mediaComammox', nob: 'mediaNob' },
} as const satisfies Record<Habitat, Record<Nitrifier, string>>;
export type ColonyKey = (typeof COLONY_KEYS)[Habitat][Nitrifier];
export type Colonies = Record<ColonyKey, number>;

/** The stock the bed keeps of each nutrient. */
export const BED_NUTRIENTS = {
  bedNitrate: 'nitrate',
  bedPhosphate: 'phosphate',
  bedPotassium: 'potassium',
  bedIron: 'iron',
} as const satisfies Record<string, Nutrient>;
export type BedNutrientKey = keyof typeof BED_NUTRIENTS;
export const BED_NUTRIENT_KEYS = Object.keys(BED_NUTRIENTS) as BedNutrientKey[];

/** The bed's stocks, its mulm apart. */
export type BedKey = BedNutrientKey | 'khReserve';

export const isBedNutrient = (resource: ResourceKey): resource is BedNutrientKey => resource in BED_NUTRIENTS;

export const mapHabitats = <T>(value: (habitat: Habitat) => T): Record<Habitat, T> => ({
  surface: value('surface'),
  bed: value('bed'),
  media: value('media'),
});

export const mapNitrifiers = <T>(value: (kind: Nitrifier) => T): Record<Nitrifier, T> => ({
  nitrosomonas: value('nitrosomonas'),
  comammox: value('comammox'),
  nob: value('nob'),
});

/** One kind's whole population, every habitat together. */
export const kindPopulation = (colonies: Colonies, kind: Nitrifier): number =>
  sum(HABITATS.map((habitat) => colonies[COLONY_KEYS[habitat][kind]]));

/** A guild's population in one habitat, every kind together. */
export const guildIn = (colonies: Colonies, guild: Guild, habitat: Habitat): number =>
  sum(KINDS[guild].map((kind) => colonies[COLONY_KEYS[habitat][kind]]));

/** A guild's whole population, every kind and habitat together. */
export const guildPopulation = (colonies: Colonies, guild: Guild): number =>
  sum(HABITATS.map((habitat) => guildIn(colonies, guild, habitat)));

/** The pools lying about the tank: food and waste in the water, the bodies of the dead, and the bed's mulm. */
export const TANK_POOLS = ['food', 'waste', 'carrion', 'mulm'] as const;
export type TankPool = (typeof TANK_POOLS)[number];

/** What hangs in the water, to settle or be strained out of it. */
export const SUSPENDED_POOLS = ['food', 'waste'] as const;
export type SuspendedPool = (typeof SUSPENDED_POOLS)[number];

/** Every pool that rots: those, and the debris the filter has trapped. */
export const ORGANIC_POOLS = [...TANK_POOLS, 'debris'] as const;
export type OrganicPool = (typeof ORGANIC_POOLS)[number];

/** All organic matter outside the living, what rotted in the filter and has yet to leave it included: it moves by organics, so its grams never move without their content. */
const ORGANIC_RESOURCES = [...ORGANIC_POOLS, 'septic'] as const;
export type OrganicResourceKey = (typeof ORGANIC_RESOURCES)[number];

export type ScalarResourceKey = Exclude<ResourceKey, OrganicResourceKey>;

export const mapTankPools = <T>(value: (pool: TankPool) => T): Record<TankPool, T> => ({
  food: value('food'),
  waste: value('waste'),
  carrion: value('carrion'),
  mulm: value('mulm'),
});

export const mapPools = <T>(value: (pool: OrganicPool) => T): Record<OrganicPool, T> => ({
  ...mapTankPools(value),
  debris: value('debris'),
});

export function isOrganicPool(resource: ResourceKey): resource is OrganicResourceKey {
  return (ORGANIC_RESOURCES as readonly ResourceKey[]).includes(resource);
}
