/**
 * Who is in the flora's pass and what each asks of the hour: every plant and
 * every kind of bloom at its own pace, with its draw on the carbon and its
 * draw on the pools, and every kind's spores with theirs.
 */

import type { PlantLight, TankLight } from '../tank/conditions.js';
import type { AlgaeState, Plant, Resources, SimulationState } from '../state.js';
import type { ThermalPace } from '../core/kinetics.js';
import { mapNutrients } from '../core/nutrients.js';
import {
  ALGAE,
  ALGAE_KINDS,
  allelopathy,
  bloomFeeder,
  bloomFixer,
  bloomTissue,
  coverageOf,
  habitatSize,
  sporeFixer,
} from '../algae/index.js';
import type { AlgaeKind, PlantSpecies } from '../tank/species.js';
import { sizeOf } from '../plants/canopy.js';
import { plantTraits } from '../plants/species.js';
import { floraPace, growthTaper, type FloraTraits } from '../systems/flora.js';
import { storeRequest, type FloraParams } from '../systems/flora-budget.js';
import { plantFeeder, poolDraws, type NutrientRequest, type TankPools } from '../systems/nutrients.js';
import { plantFixer, type CarbonFixer } from '../systems/photosynthesis.js';
import { bloomParams, unitParams } from './params.js';

/** What one of the pass asks of the carbon and of the pools. */
export interface Asking {
  fixer: CarbonFixer;
  request: NutrientRequest;
}

/** One of the flora at the hour's pace. */
interface Unit<Found extends Plant | AlgaeState> extends Asking {
  /** As the hour found it. */
  found: Found;
  traits: Readonly<FloraTraits>;
  p: FloraParams;
  pace: ThermalPace;
  /** Share of its growth its crowding leaves it, 0–1. */
  room: number;
}

export interface PlantUnit extends Unit<Plant> {
  light: PlantLight;
}

export interface BloomUnit extends Unit<AlgaeState> {
  kind: AlgaeKind;
  /** cm² or litres it has to fill. */
  habitat: number;
  /** The spores it lands. */
  sporing: Asking;
}

/** What every unit of a species shares this hour, worked out once for the species. */
function perSpecies<T>(read: (species: PlantSpecies) => T): (species: PlantSpecies) => T {
  const known = new Map<PlantSpecies, T>();
  return (species) => {
    if (!known.has(species)) known.set(species, read(species));
    return known.get(species)!;
  };
}

/** Every plant, in `plants` order. */
export function plantUnits(
  { plants, resources }: { plants: readonly Plant[]; resources: Resources },
  light: TankLight['plants'],
  pools: TankPools
): PlantUnit[] {
  const speciesHour = perSpecies((species) => ({
    traits: plantTraits(species),
    pace: floraPace(plantTraits(species), resources.temperature),
    draws: poolDraws(pools, plantFeeder(species)),
  }));
  return plants.map((found) => {
    const { traits, pace, draws } = speciesHour(found.species);
    const p = unitParams(found);
    const leafLight = light[found.id];
    return {
      found,
      light: leafLight,
      traits,
      p,
      pace,
      room: growthTaper(sizeOf(found)),
      fixer: plantFixer(found, p, leafLight.par, pace),
      request: { asked: storeRequest(found.budget, p, pace.supply), draws },
    };
  });
}

/** Every kind of bloom, in `ALGAE_KINDS` order, in the exudates of the planting as the hour starts. */
export function bloomUnits(state: SimulationState, light: TankLight['blooms'], pools: TankPools): BloomUnit[] {
  const { temperature, water } = state.resources;
  const left = allelopathy(state.plants, water);
  return ALGAE_KINDS.map((kind) => {
    const traits = ALGAE[kind];
    const found = state.algae[kind];
    const habitat = habitatSize(traits.habitat, state);
    const room = growthTaper(coverageOf(found.budget.structure, habitat, traits));
    const pace = floraPace(traits, temperature);
    const p = bloomParams(kind);
    const draws = poolDraws(pools, bloomFeeder(traits));
    const spores = bloomTissue(traits.sporeRate * room, habitat, traits);
    return {
      kind,
      found,
      habitat,
      traits,
      p,
      pace,
      room,
      fixer: bloomFixer(found, p, light[kind], pace, left, traits),
      request: { asked: storeRequest(found.budget, p, pace.supply), draws },
      sporing: { fixer: sporeFixer(spores, traits), request: { asked: mapNutrients((n) => p.qMin[n] * spores), draws } },
    };
  });
}
