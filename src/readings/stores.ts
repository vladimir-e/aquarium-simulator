import {
  droopLimits,
  fillAtDroop,
  mapNutrients,
  nutrientsIn,
  plantFeeder,
  poolDraws,
  storeFill,
  storeGap,
  tankPools,
  unitParams,
  type Nutrient,
  type NutrientVector,
  type SimulationState,
  type TunableConfig,
} from '../simulation/index.js';

/** The store of one nutrient that runs its plant's Droop limit lowest, of the plants that feed from a pool. */
export interface LowestStore {
  /** 0–1: shedding keeps the stores, so a shrunk plant's past full reads full. */
  fill: number;
  /** Its Droop limit. */
  limit: number;
  /** Under the fill deficiency is charged from, with less in the pool than its feeders' stores lack. */
  short: boolean;
}

export type PoolStores = Record<Nutrient, LowestStore>;

/** The planting's stores by the pool that fills them; null for one nothing feeds from. */
export interface PlantingStores {
  water: PoolStores | null;
  bed: PoolStores | null;
}

interface Feeder {
  /** The share of its feeding it does from the pool. */
  weight: number;
  fill: NutrientVector;
  limits: NutrientVector;
  edge: NutrientVector;
  gap: NutrientVector;
}

function poolStores(plants: readonly Feeder[], held: NutrientVector): PoolStores | null {
  const feeders = plants.filter(({ weight }) => weight > 0);
  if (feeders.length === 0) return null;
  return mapNutrients((n) => {
    const { fill, limits, edge } = feeders.reduce((low, feeder) => (feeder.limits[n] < low.limits[n] ? feeder : low));
    const lacking = feeders.reduce((mg, { weight, gap }) => mg + weight * gap[n], 0);
    return { fill: Math.min(1, fill[n]), limit: limits[n], short: fill[n] < edge[n] && lacking > held[n] };
  });
}

export function plantingStores(state: SimulationState, config: TunableConfig): PlantingStores {
  const pools = tankPools(state);
  const plants = state.plants.map((plant) => {
    const params = unitParams(plant, config.plants);
    return {
      draws: poolDraws(pools, plantFeeder(plant.species, config.nutrients)),
      fill: storeFill(plant.budget, params),
      limits: droopLimits(plant.budget, params),
      edge: fillAtDroop(params, config.plants.droopEdge),
      gap: storeGap(plant.budget, params),
    };
  });
  const fedFrom = (pool: 0 | 1): PoolStores | null =>
    poolStores(plants.map(({ draws, ...stores }) => ({ ...stores, weight: draws[pool].weight })), nutrientsIn(pools[pool].stock));
  return { water: fedFrom(0), bed: fedFrom(1) };
}
