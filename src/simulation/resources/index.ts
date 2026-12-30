/**
 * Resource module - unified resource model with metadata.
 *
 * All resources are accessed via ResourceRegistry for type-safe bounds,
 * formatting, and display. This module centralizes resource definitions
 * previously scattered across state.ts and effects.ts.
 */

export type {
  Colonies,
  ColonyKey,
  Guild,
  Habitat,
  OrganicResourceKey,
  ResourceDefinition,
  ResourceKey,
  ScalarResourceKey,
} from './types.js';
export {
  COLONY_KEYS,
  GUILDS,
  guildPopulation,
  HABITATS,
  isOrganicPool,
  mapGuilds,
  mapHabitats,
  mapPools,
  ORGANIC_POOLS,
} from './types.js';

// Mass-stored solute helpers (mass <-> ppm, mass <-> dKH / dGH)
export { getPpm, getMassFromPpm, getDkh, kitDkh, getKhMass, getDgh, getGhMass } from './helpers.js';

// Individual resource exports
export { TemperatureResource } from './temperature.js';
export { WaterResource } from './water.js';
export { SurfaceResource } from './surface.js';
export { FlowResource } from './flow.js';
export { LightResource } from './light.js';
export { FoodResource } from './food.js';
export { WasteResource } from './waste.js';
export { AmmoniaResource } from './ammonia.js';
export { NitriteResource } from './nitrite.js';
export { NitrateResource } from './nitrate.js';
export { PhosphateResource } from './phosphate.js';
export { PotassiumResource } from './potassium.js';
export { IronResource } from './iron.js';
export { OxygenResource } from './oxygen.js';
export { Co2Resource } from './co2.js';
export { KhResource } from './kh.js';
export { GhResource } from './gh.js';
export { SurfaceAobResource, SurfaceNobResource, BedAobResource, BedNobResource, MediaAobResource, MediaNobResource } from './colonies.js';

// Import for registry
import type { ResourceDefinition, ResourceKey, ScalarResourceKey } from './types.js';
import { TemperatureResource } from './temperature.js';
import { WaterResource } from './water.js';
import { SurfaceResource } from './surface.js';
import { FlowResource } from './flow.js';
import { LightResource } from './light.js';
import { AmmoniaResource } from './ammonia.js';
import { NitriteResource } from './nitrite.js';
import { NitrateResource } from './nitrate.js';
import { PhosphateResource } from './phosphate.js';
import { PotassiumResource } from './potassium.js';
import { IronResource } from './iron.js';
import { OxygenResource } from './oxygen.js';
import { Co2Resource } from './co2.js';
import { KhResource } from './kh.js';
import { GhResource } from './gh.js';
import { SurfaceAobResource, SurfaceNobResource, BedAobResource, BedNobResource, MediaAobResource, MediaNobResource } from './colonies.js';

/**
 * Registry of every scalar resource indexed by key.
 * Provides type-safe access to resource metadata.
 */
export const ResourceRegistry: Record<ScalarResourceKey, ResourceDefinition<ResourceKey>> = {
  water: WaterResource,
  temperature: TemperatureResource,
  surface: SurfaceResource,
  flow: FlowResource,
  light: LightResource,
  ammonia: AmmoniaResource,
  nitrite: NitriteResource,
  nitrate: NitrateResource,
  phosphate: PhosphateResource,
  potassium: PotassiumResource,
  iron: IronResource,
  oxygen: OxygenResource,
  co2: Co2Resource,
  kh: KhResource,
  gh: GhResource,
  surfaceAob: SurfaceAobResource,
  surfaceNob: SurfaceNobResource,
  bedAob: BedAobResource,
  bedNob: BedNobResource,
  mediaAob: MediaAobResource,
  mediaNob: MediaNobResource,
};

/**
 * Array of all resources for iteration.
 */
export const AllResources: ResourceDefinition<ResourceKey>[] = Object.values(ResourceRegistry);
