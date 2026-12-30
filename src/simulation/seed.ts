/**
 * A seed sets initial stock values and nothing else: no new dynamics, no
 * gates, no catch-up. Whatever it writes, the tick loop takes from there.
 */

import type { Resources, SimulationState } from './state.js';
import type { FishSex, FishSpecies } from './livestock/species.js';
import { colonyParams, colonyThermalPace, type ColonySpecies } from './livestock/colonies/species.js';
import { headCount, meanAnimal, stockColony } from './livestock/colonies/body.js';
import type { PlantSpecies } from './plants/species.js';
import {
  calculateSoilExchange,
  freshSubstrate,
  getSubstrateKhReserve,
  getSubstrateNutrients,
  getSubstrateOrganicReserve,
  type Substrate,
  type SubstrateType,
} from './equipment/substrate.js';
import { AIR_SATURATED_O2 } from './config/nitrogen-cycle.js';
import { ammoniaIn, colonyQuarters, restingColony, sustainedColony, type SettledColony } from './systems/nitrogen-cycle.js';
import { decompose, poolShares } from './systems/decomposition.js';
import { stepDeb, type DebParams, type DebState } from './systems/deb.js';
import { ration } from './systems/digestion.js';
import { fishParams } from './systems/fish-body.js';
import { speciesPace } from './livestock/species.js';
import { sum } from './core/sum.js';
import { DEFAULT_CONFIG } from './config/index.js';
import type { PlantsConfig } from './config/plants.js';
import { mapNutrients, type NutrientVector } from './config/nutrients.js';
import { addOrganics, foodRecipe, portion, scaleOrganics, type Organics } from './core/organics.js';
import { alkalinityMoved, MW_NO3, NH3_TO_NO2_MASS_RATIO, PROTONS_PER_N } from './core/chemistry.js';
import { getPh } from './core/carbonate.js';
import { getGhMass, getKhMass } from './resources/helpers.js';
import { mapHabitats, type Colonies, type Guild, type Habitat } from './resources/index.js';
import { STOCKED_FISH_SIZE, stockFish } from './livestock/create-fish.js';
import { createPlant } from './plants/create-plant.js';

const SEEDABLE_SUBSTRATE = ['organicReserve', 'khReserve', 'nutrients'] as const;

const SEEDABLE_RESOURCES = [
  'ammonia',
  'nitrite',
  'nitrate',
  'phosphate',
  'potassium',
  'iron',
  'oxygen',
  'co2',
  'kh',
  'gh',
] as const;

/** Each guild's whole population, spread over its habitats as a settled one stands. */
export type SeedColony = Partial<Record<Guild, number>>;

/**
 * A colony as absolute stock, or `'cycled'` — a tank that has been running a
 * month, which is a claim about the whole tank and not only its biofilter: it
 * carries the bed that month left, the nitrate that month made and the
 * hardness the bed let it keep, as well as the colony. Every one of them is
 * resolved against the tank when the seed is applied, so a preset resized or
 * rebuilt at the door still gets a filter, a bed and readings that fit it.
 * Hardscape starts as bought.
 */
export type SeedBacteria = 'cycled' | SeedColony;

/** The bed's stocks. Its *type* is configuration, not state — see `SimulationConfig`. */
export type SeedSubstrate = Partial<Pick<Substrate, (typeof SEEDABLE_SUBSTRATE)[number]>>;

/**
 * Chemistry stocks a seed may set, in the units `Resources` stores them
 * in: nitrogen compounds and nutrients as mass in mg (`getMassFromPpm`
 * converts from a test-kit reading), both hardnesses as mg of CaCO3
 * (`getKhMass` and `getGhMass` convert from degrees), dissolved gases as mg/L.
 */
export type SeedResources = Partial<Pick<Resources, (typeof SEEDABLE_RESOURCES)[number]>>;

export interface SeedFishGroup {
  species: FishSpecies;
  /** Defaults to 1. */
  count?: number;
  /** % of grown length, as stocking takes it. Defaults to `STOCKED_FISH_SIZE`. */
  size?: number;
  sex?: FishSex;
}

/** A colony by its head count; one group a species. */
export interface SeedColonyGroup {
  species: ColonySpecies;
  count: number;
}

export interface SeedPlantGroup {
  species: PlantSpecies;
  /** Defaults to 1. */
  count?: number;
  /** % of one full unit, as `sizeOf` reads it: `MIN_PLANTABLE_SIZE` to 100 (`isPlantableSize`). */
  size?: number;
  /** Ticks it has already stood in the tank, as `Plant.age`. Defaults to 0. */
  age?: number;
}

/**
 * The stocks a tank starts at, as distinct from what lives in it. The state
 * keeps it, so an hour-zero tank can be filled again the way it was first.
 */
export interface TankSeed {
  bacteria?: SeedBacteria;
  substrate?: SeedSubstrate;
  resources?: SeedResources;
}

/** Nothing here is validated or clamped — see the docs portal, State & persistence § Starting state. */
export interface PresetSeed extends TankSeed {
  fish?: SeedFishGroup[];
  colonies?: SeedColonyGroup[];
  plants?: SeedPlantGroup[];
}

/**
 * The least share of what the open surfaces and the media sustain a cycled
 * colony covers, so a scenario that says "cycled" is never handed a weaker
 * biofilter than one that waited for it. Scaffolding, to be read off month-old
 * fishless tanks at calibration.
 */
const CYCLED_AOB_COVERAGE = 0.02;
const CYCLED_NOB_COVERAGE = 0.01;

/**
 * Share of a fresh bed's organic reserve still in it on day 30 — the same tank
 * age the colony figures above were read at.
 *
 * Mulm rots first order on what is left with no substrate term, so this is one
 * curve every bed follows: at 25 °C in aerated water gravel, aqua soil and sand
 * all sit near 0.13 there, and only the grams differ. Rounded down for the
 * reason the colony is rounded up — a scenario that says "cycled" should never
 * be handed a bed still rotting harder than one that waited.
 */
const CYCLED_RESERVE_FRACTION = 0.1;

type StockedTank = Pick<SimulationState, 'tank' | 'fish' | 'colonies' | 'resources' | 'equipment'>;

/** Grams of `food` an hour that pays an animal's upkeep at the pace τ. */
function restingRation(budget: DebState, p: DebParams, tau: number, food: Organics): number {
  const { owed } = stepDeb(budget, p, { fromGut: 0, reserveYield: 0, tau, supply: 0, omega: 1 }).fluxes;
  return ration(p, owed, food);
}

/**
 * mg of ammonia a tick the tank's stock and bed put into the water at rest:
 * every fish and colony eating just the ration that pays its upkeep in the
 * water it is in, and the bed's mulm rotting. A resting animal burns all it keeps, excretes
 * its meals' excess and passes the rest, so the nitrogen of all it eats reaches
 * the water, and all the waste it makes rots in the end, whether or not it
 * settles on the way. Food fed past upkeep is left out — the seed names no
 * feeding to size it by — so under a keeper who feeds more the colony errs
 * small and grows on from the seed.
 */
function restingAmmoniaSupply(state: StockedTank): number {
  const { temperature } = state.resources;
  const food = foodRecipe(DEFAULT_CONFIG);
  const eaten = sum([
    ...state.fish.map((fish) =>
      restingRation(fish.budget, fishParams(fish), speciesPace(fish.species, temperature).tau, food)
    ),
    ...state.colonies.map((colony) => {
      const { tau } = colonyThermalPace(colony.species, temperature);
      return headCount(colony) * restingRation(meanAnimal(colony), colonyParams(colony.species), tau, food);
    }),
  ]);
  const { rotted } = decompose(state.equipment.substrate.organicReserve, poolShares('mulm', state.resources, state));
  return ammoniaIn(addOrganics(portion(food, eaten), rotted));
}

type Settled = Record<Habitat, SettledColony>;

const populationOf = (settled: Settled): number =>
  sum(Object.values(settled).map(({ population }) => population));

/**
 * Exactly `count` of a guild, spread as the live tank settles it. Cells past
 * what the habitats sustain pile up in the same proportions, and where they
 * sustain none all of them stand on the open surfaces.
 */
function spread(count: number, settle: (size: Partial<SettledColony>) => Settled): Settled {
  const settled = settle({ population: count });
  const total = populationOf(settled);
  return mapHabitats((habitat) => ({
    ...settled[habitat],
    population: total > 0 ? (settled[habitat].population * count) / total : habitat === 'surface' ? count : 0,
  }));
}

/**
 * Both guilds settled in this tank's habitats under air-saturated water, each
 * as `sized` sizes it, NOB on the nitrite AOB make beside them.
 */
function settleGuilds(
  state: StockedTank,
  sized: (guild: Guild, settle: (size: Partial<SettledColony>) => Settled) => Settled
): Colonies {
  const quarters = colonyQuarters(state);
  const water = { temperature: state.resources.temperature, ph: getPh(state.resources) };
  const aob = sized('aob', (size) => restingColony('aob', size, water, AIR_SATURATED_O2, quarters));
  const made = mapHabitats((habitat) => aob[habitat].load * NH3_TO_NO2_MASS_RATIO);
  const nob = sized('nob', (size) => restingColony('nob', size, water, AIR_SATURATED_O2, quarters, made));
  return {
    surfaceAob: aob.surface.population,
    surfaceNob: nob.surface.population,
    bedAob: aob.bed.population,
    bedNob: nob.bed.population,
    mediaAob: aob.media.population,
    mediaNob: nob.media.population,
  };
}

const spreadColony = (state: StockedTank, seed: SeedColony): Colonies =>
  settleGuilds(state, (guild, settle) => spread(seed[guild] ?? 0, settle));

/**
 * The colony a cycled tank carries: grown into the load its stock and bed put
 * on it at rest, and never less than a month-old fishless colony's share of
 * what the open surfaces and running media sustain at this warmth. The bed
 * stands out of that floor: its grains have most of the tank's room and almost
 * none of its delivery, so their area says nothing about the colony it feeds.
 */
export function cycledColony(state: StockedTank): Colonies {
  const ammonia = restingAmmoniaSupply(state);
  const load = { aob: ammonia, nob: ammonia * NH3_TO_NO2_MASS_RATIO };
  const coverage = { aob: CYCLED_AOB_COVERAGE, nob: CYCLED_NOB_COVERAGE };
  const { surface, media } = colonyQuarters(state);
  const reached = surface.ceiling + (media.flow > 0 ? media.ceiling : 0);

  return settleGuilds(state, (guild, settle) => {
    const fed = settle({ load: load[guild] });
    const least = coverage[guild] * sustainedColony(guild, state.resources.temperature, AIR_SATURATED_O2, reached);
    return populationOf(fed) < least ? spread(least, settle) : fed;
  });
}

/** The organics a bed of this type and capacity still holds once cycled. */
export function cycledReserve(type: SubstrateType, capacity: number): Organics {
  return scaleOrganics(getSubstrateOrganicReserve(type, capacity), CYCLED_RESERVE_FRACTION);
}

/**
 * Share of a fresh bed's nutrient store still in it on day 30: a plantless
 * month of the leak leaves 0.866, rounded down so a scenario that says
 * "cycled" is never handed a richer bed than one that waited.
 */
const CYCLED_BED_NUTRIENT_FRACTION = 0.85;

/** mg of each nutrient a bed of this type and capacity still holds once cycled. */
export function cycledBedNutrients(type: SubstrateType, capacity: number): NutrientVector {
  const fresh = getSubstrateNutrients(type, capacity);
  return mapNutrients((n) => fresh[n] * CYCLED_BED_NUTRIENT_FRACTION);
}

/**
 * Share of what a cycled bed released that is still in the water. Nothing in
 * a plantless, fishless tank consumes nitrate, phosphate, potassium or iron,
 * so a month of release left alone puts 17.5 ppm of nitrate in the water over
 * aqua soil — 10 from the rotted organics, 7.5 from the store's leak — but a
 * keeper changes water: a fresh soil tank's month keeps 0.28–0.32 of each
 * nutrient under a weekly 30 % change and 0.15–0.19 under a weekly 50 %. A
 * quarter sits between them, rounded to the low side because nitrate is a
 * stressor and the tank a keeper hands over has just been changed, not left
 * to load.
 */
const CYCLED_WATER_RETAINED = 0.25;

/** mg of each nutrient the organics a cycled bed rotted left in the water. */
function cycledRot(type: SubstrateType, capacity: number): NutrientVector {
  const rotted = scaleOrganics(getSubstrateOrganicReserve(type, capacity), 1 - CYCLED_RESERVE_FRACTION);
  return scaleOrganics(rotted, CYCLED_WATER_RETAINED).nutrients;
}

/**
 * mg of each nutrient a cycled tank of this bed and capacity carries: the
 * organics its bed rotted and what its nutrient store leaked, at the share
 * the keeper's changes left.
 */
export function cycledWaterNutrients(type: SubstrateType, capacity: number): NutrientVector {
  const rot = cycledRot(type, capacity);
  const fresh = getSubstrateNutrients(type, capacity);
  const kept = cycledBedNutrients(type, capacity);
  return mapNutrients((n) => rot[n] + (fresh[n] - kept[n]) * CYCLED_WATER_RETAINED);
}

/** The month `CYCLED_WATER_RETAINED` stands for, on a weekly change just under the 30 % it was read at. */
const CYCLED_HOURS = 30 * 24;
const CYCLED_CHANGE_HOURS = 7 * 24;
const CYCLED_CHANGE_SHARE = 0.25;

/**
 * mg of CaCO3 of KH and GH a cycled tank of this bed, tap and capacity
 * carries, and what its bed can still take up: a month of the soil's own
 * exchange on tap water under weekly changes, the nitrate its rotted organics
 * left spending KH as it is made. KH goes below zero where the tap brought too
 * little to pay for that nitrate.
 */
export function cycledHardness(
  type: SubstrateType,
  tapKh: number,
  tapGh: number,
  capacity: number
): { kh: number; gh: number; khReserve: number } {
  const tap = { kh: getKhMass(tapKh, capacity), gh: getGhMass(tapGh, capacity) };
  const rotNitrogen = cycledRot(type, capacity).nitrate / MW_NO3;
  const nitrified = alkalinityMoved(rotNitrogen, PROTONS_PER_N.mint + PROTONS_PER_N.nitrify);
  const bed = freshSubstrate(type, capacity);
  let { kh, gh } = tap;

  for (let hour = 1; hour <= CYCLED_HOURS; hour++) {
    const spent = nitrified * (hour / CYCLED_HOURS);
    const taken = calculateSoilExchange({ kh: kh + spent, gh, water: capacity }, bed, capacity);
    bed.khReserve -= taken;
    kh -= taken;
    gh -= taken;
    if (hour % CYCLED_CHANGE_HOURS === 0) {
      kh += CYCLED_CHANGE_SHARE * (tap.kh - kh);
      gh += CYCLED_CHANGE_SHARE * (tap.gh - gh);
    }
  }
  return { kh: kh + nitrified, gh, khReserve: bed.khReserve };
}

function writeStocks<T, K extends keyof T>(
  target: T,
  keys: readonly K[],
  values: Partial<Pick<T, K>> | undefined
): void {
  if (values === undefined) return;
  for (const key of keys) {
    const value = values[key];
    if (value !== undefined) target[key] = value;
  }
}

/** Fills an hour-zero tank from its tap: the water's hardness and what the bed has left to take, as its seed records. */
export function fillFromTap(state: SimulationState): void {
  const { capacity } = state.tank;
  const { substrate } = state.equipment;
  const { tapKh, tapGh } = state.environment;
  const { seed } = state;
  const { khReserve, ...hardness } =
    seed?.bacteria === 'cycled'
      ? cycledHardness(substrate.type, tapKh, tapGh, capacity)
      : {
          kh: getKhMass(tapKh, capacity),
          gh: getGhMass(tapGh, capacity),
          khReserve: getSubstrateKhReserve(substrate.type, capacity),
        };

  substrate.khReserve = seed?.substrate?.khReserve ?? khReserve;
  state.resources.kh = seed?.resources?.kh ?? hardness.kh;
  state.resources.gh = seed?.resources?.gh ?? hardness.gh;
}

/** Lays an hour-zero tank's bed as its seed records it, and fills the tank over it. */
export function seedBed(state: SimulationState): void {
  const { capacity } = state.tank;
  const { substrate } = state.equipment;
  const { seed } = state;

  if (seed?.bacteria === 'cycled') {
    writeStocks(substrate, SEEDABLE_SUBSTRATE, {
      organicReserve: cycledReserve(substrate.type, capacity),
      nutrients: cycledBedNutrients(substrate.type, capacity),
    });
  }
  writeStocks(substrate, SEEDABLE_SUBSTRATE, seed?.substrate);
  fillFromTap(state);
}

function seedTank(state: SimulationState, seed: TankSeed): void {
  state.seed = seed;

  if (seed.bacteria === 'cycled') {
    Object.assign(state.resources, cycledWaterNutrients(state.equipment.substrate.type, state.tank.capacity));
  }
  writeStocks(state.resources, SEEDABLE_RESOURCES, seed.resources);
  seedBed(state);
  seedColony(state);
}

/** Settles an hour-zero tank's colony as its seed records it. */
export function seedColony(state: SimulationState): void {
  const bacteria = state.seed?.bacteria;
  if (bacteria === undefined) return;
  Object.assign(state.resources, bacteria === 'cycled' ? cycledColony(state) : spreadColony(state, bacteria));
}

export function applySeed(state: SimulationState, seed: PresetSeed, plantsConfig: PlantsConfig): void {
  const { fish, colonies, plants, ...tank } = seed;

  for (const group of fish ?? []) {
    for (let i = 0; i < (group.count ?? 1); i++) {
      state.fish.push(
        stockFish({
          species: group.species,
          size: group.size ?? STOCKED_FISH_SIZE,
          sex: group.sex,
          rng: state.rng,
        })
      );
    }
  }

  state.colonies = (colonies ?? []).map(({ species, count }) => stockColony(species, count));

  for (const group of plants ?? []) {
    for (let i = 0; i < (group.count ?? 1); i++) {
      state.plants.push(
        createPlant({
          species: group.species,
          size: group.size,
          age: group.age,
          rng: state.rng,
          plantsConfig,
        })
      );
    }
  }

  seedTank(state, tank);
}
