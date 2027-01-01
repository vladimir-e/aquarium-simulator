import {
  COLONY_SPECIES_DATA,
  DEFAULT_CONFIG,
  FISH_SPECIES_DATA,
  GROWTH_FORMS,
  NO_ORGANICS,
  PLANT_SPECIES_DATA,
  colonyHabitat,
  colonyParams,
  colonyThermalPace,
  fishLength,
  fishMass,
  fishParams,
  gasSaturation,
  gutCapacity,
  habitatFill,
  headCount,
  loadStress,
  mature,
  meanAnimal,
  offshootShare,
  oxygenPace,
  plantParams,
  roomPast,
  sizeOf,
  storeFill,
  tankPaces,
  wellFed,
  worthInFish,
  type Colony,
  type Fish,
  type NutrientVector,
  type SimulationState,
} from '../../index.js';
import type { Levels } from '../draw/anatomy.js';
import type { Species } from '../draw/catalogue.js';
import type { PlantLevels } from '../draw/foliage.js';
import { seedOf } from '../draw/random.js';
import { DAY, total } from '../figures.js';
import { mealsOf, memberOf, reserveOf, tollOn, type Lived } from '../lenses/condition.js';
import { HARM_AT } from '../lenses/harms.js';
import { limitsOf, lightOf, type Limit } from '../lenses/limits.js';
import { once } from '../once.js';
import { sayGrams, sayLength } from './about.js';

/** What of an organism's a row tells, by the colour it is drawn in. */
export type Dye = 'gut' | 'reserve' | 'brood' | 'taken';

export interface Held {
  name: string;
  value: string;
  mark?: Dye;
  /** Its value is a remark and no figure. */
  isWords?: boolean;
  /** 0–1, for what has a full. */
  level?: number;
}

/** What the engine holds of the one a species is read on: told, and drawn. Its reserve is that of the hungriest, whichever that is. */
export type Body = { rows: Held[] } & ({ kind: 'animal'; levels: Levels } | { kind: 'plant'; levels: PlantLevels });

const percent = (share: number): string => `${Math.round(100 * share)}%`;
const clamped = (share: number): number => Math.max(0, Math.min(1, share));

/** Points a harm has to have taken in the last day to stain. */
export const STAINS = 0.05;

/** The harm that took most from it in its last day, its age aside; none where nothing took a figure's worth. */
export function worstHarm(tank: Lived, species: Species): string | null {
  const id = memberOf(tank, species);
  const costs = (id && tollOn(tank, species, id)?.costs) || [];
  return costs.find(({ by, points }) => by !== 'age' && points >= STAINS)?.by ?? null;
}

/** What it has taken up nearest to harming it. */
export function takenUp(limits: Limit[]): { limit: Limit; name: string; row: Held; share: number } | null {
  const loads = limits.flatMap((limit) => (limit.carried === undefined ? [] : [{ limit, share: limit.carried / limit.harmed.high! }]));
  if (loads.length === 0) return null;
  const { limit, share } = loads.reduce((a, b) => (b.share > a.share ? b : a));
  const name = limit.harm === 'ammonia' ? 'Ammonia' : limit.name;
  return { limit, name, share, row: { name: `${name} taken up, of what harms it`, value: percent(share), mark: 'taken', level: clamped(share) } };
}

function broodOf(fish: Fish, { clutches }: SimulationState): { row: Held; built: number } | null {
  if (fish.sex !== 'female') return null;
  const { breeding } = FISH_SPECIES_DATA[fish.species];
  if (!mature(fish.budget, fishParams(fish))) return { row: { name: 'Brood', value: 'too young', mark: 'brood', level: 0 }, built: 0 };
  const carried = clutches.find(({ motherId }) => motherId === fish.id);
  if (carried && breeding.mode === 'livebearer') return { row: { name: `Carrying ${carried.eggs}`, value: `${percent(carried.development)} grown`, mark: 'brood', level: clamped(carried.development) }, built: clamped(carried.development) };
  const built = clamped(fish.budget.broodBuffer / (fishParams(fish).E0 * (breeding.mode === 'livebearer' ? 1 : breeding.clutchSize)));
  return { row: { name: 'Next brood', value: `${percent(built)} built`, mark: 'brood', level: built }, built };
}

/** A gut filled in water that slows an animal holds more than it now has room for. */
const OVER_FULL = 1.05;

const gutRow = (share: number): Held => ({ name: 'Gut', value: share > OVER_FULL ? `${share.toFixed(1)}× its fill` : `${percent(Math.min(1, share))} full`, mark: 'gut', level: clamped(share) });
const reserveRow = (share: number): Held => ({ name: 'Reserve', value: `${percent(share)} full`, mark: 'reserve', level: clamped(share) });

/** What a fish ate over its last day, by what one of its size takes up in one. */
function mealRow(tank: Lived, fish: Fish): Held[] {
  const meals = mealsOf(tank, fish);
  if (meals.length === 0) return [];
  return [{ name: meals.length === DAY ? 'Ate in a day' : `Ate in ${meals.length} h`, value: `${percent(total(meals.map(({ share }) => share)))} of a ration` }];
}

function ofFish(tank: Lived, fish: Fish, limits: Limit[], stain: Levels['stain']): Body {
  const { state } = tank;
  const pace = tankPaces(state, DEFAULT_CONFIG)[state.fish.indexOf(fish)]!;
  const gut = worthInFish(fish.gut) / (gutCapacity(fish, pace) || 1);
  const reserve = reserveOf(tank, fish.species)! / 100;
  const [brood, taken] = [broodOf(fish, state), takenUp(limits)];
  return {
    kind: 'animal',
    rows: [
      gutRow(gut),
      ...mealRow(tank, fish),
      reserveRow(reserve),
      ...(brood ? [brood.row] : []),
      ...(taken ? [taken.row] : []),
      { name: 'Size', value: `${sayLength(fishLength(fish))}, ${sayGrams(fishMass(fish))}` },
      { name: 'Age', value: `${Math.floor(fish.age / DAY)} days` },
    ],
    levels: { gut, reserve, load: taken?.share ?? 0, brood: brood && brood.built, stain },
  };
}

/** What a whole colony's guts hold full, in grams of fish, each animal of it a fish's gut on the mean animal's budget. */
function colonyGut({ species, budget, load }: Colony, { resources, environment }: SimulationState): number {
  const { livestock } = DEFAULT_CONFIG;
  const { hardiness, toxinEdges } = COLONY_SPECIES_DATA[species];
  const pace = {
    ...colonyThermalPace(species, resources.temperature),
    omega: oxygenPace(resources.oxygen, gasSaturation(resources.temperature, environment.roomCo2).oxygen, livestock.oxygenHalfSaturation),
    stress: loadStress(load, hardiness, livestock, toxinEdges),
  };
  return headCount({ species, budget }) * roomPast(NO_ORGANICS, meanAnimal({ species, budget }), colonyParams(species), pace);
}

function ofColony(tank: Lived, colony: Colony, limits: Limit[], stain: Levels['stain']): Body {
  const { state } = tank;
  const gut = worthInFish(colony.gut) / (colonyGut(colony, state) || 1);
  const reserve = wellFed(colony.budget, colonyParams(colony.species));
  const taken = takenUp(limits);
  const fill = habitatFill(colony, colonyHabitat(state)) / 100;
  return {
    kind: 'animal',
    rows: [gutRow(gut), reserveRow(reserve), ...(taken ? [taken.row] : []), { name: 'Room it fills', value: percent(fill), level: clamped(fill) }],
    levels: { gut, reserve, load: taken?.share ?? 0, brood: null, stain },
  };
}

/** Every store a plant keeps, as a keeper calls what is in it. */
export const STORES: Record<keyof NutrientVector, string> = { nitrate: 'Nitrogen', phosphate: 'Phosphorus', potassium: 'Potassium', iron: 'Iron' };

function ofPlant(state: SimulationState, at: number, stain: PlantLevels['stain']): Body {
  const plant = state.plants[at]!;
  const light = lightOf(state)[at]!;
  const params = plantParams(plant.species, DEFAULT_CONFIG.plants);
  const reserve = wellFed(plant.budget, params);
  const fills = storeFill(plant.budget, params);
  const built = offshootShare(plant);
  return {
    kind: 'plant',
    rows: [
      { name: 'Light, of what it needs', value: `${Math.round(100 * light.needShare)}%` },
      reserveRow(reserve),
      ...(Object.keys(STORES) as (keyof NutrientVector)[]).map((store): Held => ({ name: STORES[store], ...(fills[store] > OVER_FULL ? { value: 'more than it can use', isWords: true } : { value: `${percent(fills[store])} full` }), level: clamped(fills[store]) })),
      { name: 'Standing', value: `${sayLength(light.heightCm)} tall` },
      { name: 'Plantlet', value: `${percent(built)} built`, mark: 'brood', level: built },
    ],
    levels: {
      seed: seedOf(plant.id) % 997,
      fullness: clamped(sizeOf(plant) / 100),
      reserve,
      roots: GROWTH_FORMS[PLANT_SPECIES_DATA[plant.species].growthForm].rootShare,
      offshoot: built,
      stain,
    },
  };
}

/** Null for a species with nobody left. */
export const bodyOf = once((tank: Lived, species: Species): Body | null => {
  const { state } = tank;
  const id = memberOf(tank, species);
  const { organ = null, leaf = null } = HARM_AT[worstHarm(tank, species) ?? ''] ?? {};
  const [fish, colony, at] = [state.fish.find((one) => one.id === id), state.colonies.find((one) => one.species === species), state.plants.findIndex((one) => one.id === id)];
  if (colony) return ofColony(tank, colony, limitsOf(tank, species), organ);
  if (fish) return ofFish(tank, fish, limitsOf(tank, species), organ);
  return at >= 0 ? ofPlant(state, at, leaf) : null;
});
