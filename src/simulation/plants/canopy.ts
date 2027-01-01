/**
 * The canopy — how much plant there is, where it stands, and the light at its
 * own height.
 *
 * A unit spreads its leaves evenly from the floor to its height over the floor
 * it stands on. The light it reads is the substrate PAR scaled by
 *
 *   leaf  s_i = f · exp( k·z_i + ½·k_L·(LAI_i − L_i) − Σ_{j≠i} c_j·τ_j(z_i) ),  z_i = h_i / 2
 *   top   χ_i = f · exp( k·h_i − Σ_{j≠i} c_j·τ_j(h_i) )
 *
 *   τ_j(z) = 1 − exp(−k_L·L_j·max(0, 1 − z/h_j))
 *   c_j    = F_j / A
 *
 * with k the water's extinction as it stands and k_L the leaves'; f the share
 * of a leaf's light the film coating it passes; F the floor a unit stands on
 * and L its leaf area index over it, LAI a full unit's; A the floor area; h the
 * plant's height. Water above a leaf is a gain over the substrate. A unit's
 * own crown is written against a full unit's, so a lone grown plant reads the
 * care-sheet light at its leaf and a thinner one is less self-shaded; a carpet
 * is as thick at any size, and never is. The crown top has none of its own
 * leaves above it. Other crowns fall at random over the
 * floor, so each takes at most its floor share, and a crown no taller than a
 * leaf never shades it.
 */

import type { Plant, SimulationState } from '../state.js';
import { calculateFloorArea, calculateTankHeight } from '../core/geometry.js';
import { sum } from '../core/sum.js';
import { lampOutput, parAtFloor } from '../equipment/light.js';
import { growthFormOf, plantTraits, type PlantSpecies } from './species.js';
import { dailyLightEdge, TISSUE_PER_RATE_UNIT } from '../systems/flora.js';
import type { AlgaeKind } from '../algae/traits.js';
import { mapKinds } from '../algae/blooms.js';
import {
  bloomPass,
  lightLoss,
  waterExtinction,
  WATER_ATTENUATION_PER_CM,
  type LightLoss,
} from '../algae/light-loss.js';

/** Beer–Lambert extinction per unit of leaf area index, what a canopy takes from the light below it: broad-leaved canopies run 0.6–0.8 (Monsi & Saeki). */
export const LEAF_ATTENUATION_PER_LAI = 0.7;

/** A unit of a species at a size. */
export interface Unit {
  species: PlantSpecies;
  size: number;
}

/** A plant as the canopy reads it: its species and the structure its budget holds. */
export type Planted = Pick<Plant, 'species' | 'budget'>;

/**
 * cm² of leaf a rate unit is: the unit photosynthesis, respiration, plant power
 * and plant waste are all rated in. 30 mg of CO₂ an hour over 0.05 m² is about
 * 3.8 µmol/m²/s, inside the 1–10 µmol/m²/s that saturated submerged leaves fix.
 */
export const LEAF_AREA_PER_RATE_UNIT = 500;

export function plantHeight(plant: Unit, waterDepth: number): number {
  const form = growthFormOf(plant.species);
  return Math.min(waterDepth, form.heightCm * (plant.size / 100) ** form.heightExponent);
}

/** cm² of floor it stands on: what of its growth does not go into height goes across. */
export function footprint(plant: Unit): number {
  const form = growthFormOf(plant.species);
  return form.footprintCm2 * (plant.size / 100) ** (1 - form.heightExponent);
}

/** Its leaf over the floor it stands on. */
function leafAreaIndex(plant: Unit): number {
  const form = growthFormOf(plant.species);
  return form.leafAreaIndex * (plant.size / 100) ** form.heightExponent;
}

/** One-sided leaf area, cm². */
export function leafArea(plant: Unit): number {
  const form = growthFormOf(plant.species);
  return form.leafAreaIndex * form.footprintCm2 * (plant.size / 100);
}

/** cm² of leaf a planting holds. */
export const leafSurface = (plants: readonly Planted[]): number => sum(plants.map((plant) => leafArea(unitOf(plant))));

export function rateUnits(plant: Unit): number {
  return leafArea(plant) / LEAF_AREA_PER_RATE_UNIT;
}

/** Grams of organic matter in this much size of a species, by its leaf. */
export function tissueMass(species: PlantSpecies, size: number): number {
  return rateUnits({ species, size }) * TISSUE_PER_RATE_UNIT;
}

/** Its size: the structure it holds over a grown unit's. */
export function sizeOf(plant: Planted): number {
  return (100 * plant.budget.structure) / tissueMass(plant.species, 100);
}

export function unitOf(plant: Planted): Unit {
  return { species: plant.species, size: sizeOf(plant) };
}

/**
 * The share of the lamp's light each taker lets through to a plant's mean leaf;
 * their product is the leaf's share of the lamp.
 */
export interface LightPath {
  water: number;
  /** Past 1 where its own crown, sparser than a full unit's, shades its leaf less than the care sheet assumes. */
  canopy: number;
  blooms: Record<AlgaeKind, number>;
}

/** Light at a plant's height over the PAR at the substrate. */
export interface CanopyLight {
  /** At its mean leaf: what it fixes carbon on. */
  leaf: number;
  /** At the top of its crown: what burns it. */
  top: number;
  path: LightPath;
}

/** Share of the floor a unit stands on. */
export function floorShare(plant: Unit, capacity: number): number {
  return footprint(plant) / calculateFloorArea(capacity);
}

interface Crown {
  height: number;
  leafAreaIndex: number;
  floorShare: number;
}

function crownOf(plant: Unit, waterDepth: number, capacity: number): Crown {
  return {
    height: plantHeight(plant, waterDepth),
    leafAreaIndex: leafAreaIndex(plant),
    floorShare: floorShare(plant, capacity),
  };
}

/** Share of the floor's light a crown takes at height `z`: c·τ(z). */
function shadeAt(crown: Crown, z: number, leafAttenuation: number): number {
  if (crown.height <= z) return 0;
  return crown.floorShare * (1 - Math.exp(-leafAttenuation * crown.leafAreaIndex * (1 - z / crown.height)));
}

function overLeaf(plant: Unit, depth: number, loss: LightLoss): Pick<LightPath, 'water' | 'blooms'> {
  const below = depth - plantHeight(plant, depth) / 2;
  return {
    water: Math.exp(-WATER_ATTENUATION_PER_CM * below),
    blooms: mapKinds((kind) => bloomPass(loss.blooms[kind], below)),
  };
}

/**
 * Per plant, in `plants` order, through the water and the blooms as they
 * stand. A lone unit above a few % of a unit reads more light at its leaf the
 * smaller it is. Below that a rosette or clump loses water gain faster than it
 * gains self-shade relief, and in a shorter canopy the neighbours' shade takes
 * the relief back.
 */
export function canopyLight(planted: readonly Planted[], capacity: number, loss: LightLoss): CanopyLight[] {
  const plants = planted.map(unitOf);
  const depth = calculateTankHeight(capacity);
  const k = LEAF_ATTENUATION_PER_LAI;
  const { extinction, leafPass } = loss;
  const crowns = plants.map((plant) => crownOf(plant, depth, capacity));

  // Carpet patches all stand at one height, so each height's shade is read once.
  const shadesAt = new Map<number, number[]>();
  const shadeOver = (i: number, z: number): number => {
    let shades = shadesAt.get(z);
    if (shades === undefined) shadesAt.set(z, (shades = crowns.map((crown) => shadeAt(crown, z, k))));
    let above = 0;
    for (let j = 0; j < shades.length; j++) if (j !== i) above += shades[j];
    return above;
  };

  return plants.map((plant, i) => {
    const own = crowns[i];
    const meanLeaf = own.height / 2;
    const aboveLeaf = shadeOver(i, meanLeaf);
    const aboveTop = shadeOver(i, own.height);
    const selfShadeRelief = 0.5 * k * (growthFormOf(plant.species).leafAreaIndex - own.leafAreaIndex);
    return {
      leaf: leafPass * Math.exp(extinction * meanLeaf + selfShadeRelief - aboveLeaf),
      top: leafPass * Math.exp(extinction * own.height - aboveTop),
      path: { ...overLeaf(plant, depth, loss), canopy: Math.exp(selfShadeRelief - aboveLeaf) },
    };
  });
}

/** The light at the floor, under no leaf. */
export interface FloorLight {
  /** PAR, µmol/m²/s: 0 with the lamp off. */
  par: number;
  /** The last 24 hours of it, this one at `par`, mol/m²/d. */
  dailyLight: number;
}

/** The light one plant stands in, at its own height. */
export interface PlantLight extends CanopyLight {
  /** PAR at its mean leaf, µmol/m²/s. */
  par: number;
  /** PAR at the top of its crown, what the light-high stressor reads. */
  crownPar: number;
  /** The day's light at its mean leaf, mol/m²/d. */
  dailyLight: number;
  /** That day's light over the day its species is rated to live on. */
  needShare: number;
  /** The day's light at the substrate that leaves its leaf on the species edge. */
  substrateEdge: number;
  heightCm: number;
}

/** A plant's light at its place in the canopy, on this light at the floor. */
export function lightAtHeight(
  plant: Unit,
  canopy: CanopyLight,
  floor: FloorLight,
  waterDepth: number
): PlantLight {
  const dailyLight = floor.dailyLight * canopy.leaf;
  const edge = dailyLightEdge(plantTraits(plant.species));
  return {
    ...canopy,
    par: floor.par * canopy.leaf,
    crownPar: floor.par * canopy.top,
    dailyLight,
    needShare: dailyLight / edge,
    substrateEdge: edge / canopy.leaf,
    heightCm: plantHeight(plant, waterDepth),
  };
}

/**
 * Every plant's light, by its id, where this much of it lands at the floor
 * through water and blooms that take this `loss`. One O(N²) canopy pass.
 */
export function readPlantLight(
  { plants, tank: { capacity } }: Pick<SimulationState, 'plants' | 'tank'>,
  floor: FloorLight,
  loss: LightLoss
): Record<string, PlantLight> {
  const depth = calculateTankHeight(capacity);
  const canopies = canopyLight(plants, capacity, loss);
  return Object.fromEntries(plants.map((plant, i) => [plant.id, lightAtHeight(unitOf(plant), canopies[i], floor, depth)]));
}

/** Floor the planting claims, cm²: the footprint every unit has once it is grown. */
export function claimedFloor(plants: readonly Pick<Plant, 'species'>[]): number {
  return plants.reduce((sum, plant) => sum + growthFormOf(plant.species).footprintCm2, 0);
}

/** The floor its units stand on over the floor there is. Past 1 the planting has outgrown it. */
export function floorCover(plants: readonly Planted[], capacity: number): number {
  return sum(plants.map((plant) => floorShare(unitOf(plant), capacity)));
}

/** Share of the substrate light the canopy takes before it reaches the floor. */
export function floorShade(plants: readonly Planted[], capacity: number): number {
  const depth = calculateTankHeight(capacity);
  const taken = plants.reduce(
    (sum, plant) => sum + shadeAt(crownOf(unitOf(plant), depth, capacity), 0, LEAF_ATTENUATION_PER_LAI),
    0
  );
  return 1 - Math.exp(-taken);
}

/**
 * PAR that reaches the floor while the lamp is on: its rating through the
 * water as it stands, less the canopy's floor shade.
 */
export function floorLight(state: Pick<SimulationState, 'plants' | 'tank' | 'equipment' | 'algae'>): number {
  const { capacity } = state.tank;
  return parAtFloor(lampOutput(state.equipment.light), capacity, waterExtinction(state)) * (1 - floorShade(state.plants, capacity));
}

/**
 * The share of the planting's light each kind of bloom takes: what it takes at
 * each plant's mean leaf, weighted by the plant's leaf area. With nothing
 * planted it takes none.
 */
export function plantLightTaken(
  state: Pick<SimulationState, 'plants' | 'tank' | 'equipment' | 'algae'>
): Record<AlgaeKind, number> {
  const depth = calculateTankHeight(state.tank.capacity);
  const loss = lightLoss(state);
  const units = state.plants.map(unitOf);
  const passed = units.map((plant) => overLeaf(plant, depth, loss).blooms);
  const leaf = units.reduce((sum, plant) => sum + leafArea(plant), 0);
  return mapKinds((kind) =>
    leaf > 0 ? units.reduce((sum, plant, i) => sum + leafArea(plant) * (1 - passed[i][kind]), 0) / leaf : 0
  );
}

export function isOvergrown(state: Pick<SimulationState, 'plants' | 'tank'>): boolean {
  return floorCover(state.plants, state.tank.capacity) > 1;
}
