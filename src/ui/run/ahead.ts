/**
 * The hour the next tick runs, settled in the tick's own order: the
 * environment, the flora pass — plants and the blooms — with its effects
 * applied, the livestock, then their bodies. Every readout that says what the next
 * tick will do reads it here, so a plant, a fish and a bloom are read on the
 * same hour.
 */

import {
  addOrganics,
  ALGAE_KINDS,
  bloomCoverage,
  dailyLightIntegral,
  debParams,
  decomposePools,
  filterFlush,
  foodRecipe,
  mapKinds,
  upkeepFood,
  type AlgaeKind,
  type BloomHour,
  type ColonyHour,
  type Effect,
  type FishHour,
  type FloraFluxes,
  type FloraState,
  type Organics,
  type PlantLight,
  type PoolHour,
  type SimulationState,
  type VitalityResult,
} from '../../simulation/index.js';
import { getPh } from '../../simulation/core/carbonate.js';
import type { FishMeal } from '../../simulation/livestock/index.js';
import { GILL_EXCRETION } from '../../simulation/livestock/release.js';
import { runHour } from '../../simulation/tick.js';
import type { FormVector, TunableConfig } from '../../simulation/config/index.js';
import { nitrifyTank } from '../../simulation/systems/index.js';
import { mapPools, type OrganicPool } from '../../simulation/resources/index.js';
import { NO_ORGANICS } from '../../simulation/core/organics.js';
import { sum } from '../../simulation/core/sum.js';
import { TICKS_PER_DAY } from '../utils/clock.js';

export interface PlantAhead {
  vitality: VitalityResult;
  /** What its budget does over the hour. */
  fluxes: FloraFluxes;
  light: PlantLight;
  /** Whether its buffer buys an offshoot over the hour. */
  buds: boolean;
  /** Its budget as the tick leaves it, any offshoot cut loose; null if it dies. */
  next: FloraState | null;
}

export interface FishAhead {
  vitality: VitalityResult;
  /** Its budget's hour: its pace, what it digested, what the budget did. */
  hour: FishHour;
  /** What it eats of the food and of the bodies. */
  eaten: FishMeal;
  /** The rate an hour the larger fish take it at. */
  hunted: number;
  /** Whether it spawns or fathers a brood over the hour. */
  broods: boolean;
}

export interface BloomAhead extends Omit<BloomHour, 'spores'> {
  /** Condition as the tick leaves the bloom, its spores landed. */
  condition: number;
  /** Coverage as the tick leaves the bloom, the colonies' grazing with it. */
  coverage: number;
}

export interface HourAhead {
  /** In `state.plants` order. */
  plants: PlantAhead[];
  /** In `state.fish` order. */
  fish: FishAhead[];
  /** In `state.colonies` order. */
  colonies: ColonyHour[];
  algae: Record<AlgaeKind, BloomAhead>;
  /** The substrate's day of light the tick reads, mol/m²/d. */
  dailyLight: number;
  /** Waste the plants shed — their steady rate, apart from a death's one-off lump. */
  shedding: Organics;
  /** Waste the blooms shed, and over a bare floor what sinks of them — apart from a die-back's one-off lump. */
  bloomWaste: Organics;
  /** What sinks of the blooms into the bed. */
  bloomMulm: Organics;
  /** Waste the fish and the colonies pass, and what their clutches and young come to: the dead are bodies, and no waste. */
  livestockWaste: Organics;
  /** Grams of each organic pool the colonies eat, before the hour's rot meets it. */
  grazed: Record<OrganicPool, number>;
  /** mg of NH₃ the livestock excrete through their gills. */
  gillAmmonia: number;
  /** Grams of food a day that would pay the fish's upkeep at the hour's pace; null when no amount of it would. */
  upkeepFood: number | null;
  /** Litres of water the hour's rot and nitrifiers meet. */
  water: number;
  /** Dissolved O₂, mg/L, everything in the hour breathes on. */
  oxygen: number;
  /** pH the hour's nitrifiers feed at. */
  ph: number;
  /** What the hour's decomposition does to each organic pool as it meets it, the fish fed and the hour's waste shed. */
  rot: Record<OrganicPool, PoolHour>;
  /** What of the filter's rot its flow carries out into the water. */
  flushed: Organics;
  /** mg of each form the plants' stores take up from the water. */
  waterUptake: FormVector;
}

const gillAmmonia = (effects: readonly Effect[]): number =>
  sum(
    effects.flatMap((effect) =>
      effect.resource === 'ammonia' && effect.source === GILL_EXCRETION ? [effect.delta] : []
    )
  );

export function readHourAhead(state: SimulationState, config: TunableConfig): HourAhead {
  const { settled: opened, flora, planted, livestock, bodies, living, oxygen } = runHour(state, config);
  const standing = new Set(state.plants.map((plant) => plant.id));
  const budded = new Set(
    planted.plants.filter((plant) => !standing.has(plant.id)).map((plant) => plant.parentId)
  );
  const food = foodRecipe(config);
  const sunk = addOrganics(...ALGAE_KINDS.map((kind) => flora.algae[kind].settled));
  const bare = state.equipment.substrate.type === 'none';
  const rot = decomposePools(living, oxygen, nitrifyTank(living, config, oxygen).oxygen.media, config.decomposition);
  const daily = TICKS_PER_DAY * sum(livestock.hours.map((hour) => upkeepFood(debParams(hour.fish.species), hour.fluxes.owed, food)));

  return {
    plants: state.plants.map((plant, i) => ({
      vitality: flora.vitalities[i],
      fluxes: flora.fluxes[i],
      light: flora.light[i],
      buds: budded.has(plant.id),
      next: planted.plants.find((after) => after.id === plant.id)?.budget ?? null,
    })),
    fish: state.fish.map((fish, i) => ({
      vitality: livestock.vitalities[i],
      hour: livestock.hours[i],
      eaten: livestock.eaten[i],
      hunted: livestock.hunted[i],
      broods: bodies.bred.has(fish.id),
    })),
    colonies: livestock.colonies,
    algae: mapKinds((kind) => {
      const { vitality, light, fluxes, shedding, settled, waterUptake, allelopathy } = flora.algae[kind];
      return {
        vitality,
        light,
        fluxes,
        shedding,
        settled,
        waterUptake,
        allelopathy,
        condition: planted.algae[kind].condition,
        coverage: bloomCoverage(living, kind),
      };
    }),
    dailyLight: dailyLightIntegral(opened.resources.lightByHour),
    shedding: flora.shedding,
    bloomWaste: addOrganics(...ALGAE_KINDS.map((kind) => flora.algae[kind].shedding), ...(bare ? [sunk] : [])),
    bloomMulm: bare ? NO_ORGANICS : sunk,
    livestockWaste: addOrganics(
      livestock.feces,
      bodies.waste,
      ...livestock.colonies.flatMap(({ feces, lost }) => [feces, lost])
    ),
    grazed: mapPools((pool) => sum(livestock.colonies.map(({ eaten }) => eaten[pool].grams))),
    gillAmmonia: gillAmmonia(livestock.effects),
    upkeepFood: Number.isFinite(daily) ? daily : null,
    water: living.resources.water,
    oxygen,
    ph: getPh(living.resources),
    rot,
    flushed: filterFlush(living, rot.debris).flushed,
    waterUptake: flora.waterUptake,
  };
}
