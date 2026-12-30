/**
 * Resource type definitions for the unified resource model.
 */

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
  /** Optional safe range for livestock/plants */
  safeRange?: { min: number; max: number };
  /** Optional stress range (outside safe but survivable) */
  stressRange?: { min: number; max: number };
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
  | 'mulm'
  | 'ammonia'
  | 'nitrite'
  | 'nitrate'
  | 'phosphate'
  | 'potassium'
  | 'iron'
  | 'oxygen'
  | 'co2'
  | 'kh'
  | 'gh'
  | ColonyKey;

/** The nitrifiers: ammonia-oxidisers and nitrite-oxidisers. */
export const GUILDS = ['aob', 'nob'] as const;
export type Guild = (typeof GUILDS)[number];

/** Where nitrifiers live: on the surfaces open to the water, in the bed, and on the filter media. */
export const HABITATS = ['surface', 'bed', 'media'] as const;
export type Habitat = (typeof HABITATS)[number];

/** The stock each guild keeps in each habitat, in units of 10⁶ cells. */
export const COLONY_KEYS = {
  surface: { aob: 'surfaceAob', nob: 'surfaceNob' },
  bed: { aob: 'bedAob', nob: 'bedNob' },
  media: { aob: 'mediaAob', nob: 'mediaNob' },
} as const satisfies Record<Habitat, Record<Guild, string>>;
export type ColonyKey = (typeof COLONY_KEYS)[Habitat][Guild];
export type Colonies = Record<ColonyKey, number>;

export const mapHabitats = <T>(value: (habitat: Habitat) => T): Record<Habitat, T> => ({
  surface: value('surface'),
  bed: value('bed'),
  media: value('media'),
});

export const mapGuilds = <T>(value: (guild: Guild) => T): Record<Guild, T> => ({ aob: value('aob'), nob: value('nob') });

/** A guild's whole population, every habitat together. */
export const guildPopulation = (colonies: Colonies, guild: Guild): number =>
  sum(HABITATS.map((habitat) => colonies[COLONY_KEYS[habitat][guild]]));

export const ORGANIC_POOLS = ['food', 'waste', 'mulm'] as const;

/** The organic pools, the bed's mulm among them: they move by organics, so their grams never move without their content. */
export type OrganicResourceKey = (typeof ORGANIC_POOLS)[number];

export type ScalarResourceKey = Exclude<ResourceKey, OrganicResourceKey>;

export function mapPools<T>(value: (pool: OrganicResourceKey) => T): Record<OrganicResourceKey, T> {
  return Object.fromEntries(ORGANIC_POOLS.map((pool) => [pool, value(pool)])) as Record<OrganicResourceKey, T>;
}

export function isOrganicPool(resource: ResourceKey): resource is OrganicResourceKey {
  return (ORGANIC_POOLS as readonly ResourceKey[]).includes(resource);
}
