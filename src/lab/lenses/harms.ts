import {
  DEFAULT_CONFIG,
  dailyLightIntegral,
  droopLimits,
  floraPace,
  getDkh,
  inorganicCarbon,
  plantFixer,
  plantParams,
  plantTraits,
  usableCarbon,
  type CarbonFixer,
  type NutrientVector,
  type SimulationState,
} from '../../index.js';
import type { ReadingId } from '../../readings/index.js';
import type { Organ } from '../draw/anatomy.js';
import { isAnimal, type Species } from '../draw/catalogue.js';
import type { LeafPlace } from '../draw/foliage.js';
import { memberOf, type Lived } from './condition.js';
import { lightOf } from './limits.js';

/** Where a harm comes from and where it is done. */
export interface Harm {
  /** The reading it is read under, for a plant what it runs shortest of; none for one nothing in the tank sets. */
  reading: ReadingId | null | ((state: SimulationState, at: number) => ReadingId);
  /** The part of an animal it takes, and of a plant; left out where the engine never charges it to one, and for age, that is no fault of any part. */
  organ?: Organ;
  leaf?: LeafPlace;
}

const least = (shares: Partial<Record<ReadingId, number>>): ReadingId => (Object.entries(shares) as [ReadingId, number][]).reduce((a, b) => (b[1] < a[1] ? b : a))[0];

/** Hours a care sheet's lamp burns a day. */
const FULL_DAY = 8;

/** What a hungry plant has the smallest share of its fill of: the light of its day, the carbon in the water, or warmth it can feed in. */
function hungersFor(state: SimulationState, at: number): ReadingId {
  const plant = state.plants[at]!;
  const { co2, kh, water, lightByHour, temperature } = state.resources;
  const day = dailyLightIntegral(lightByHour);
  const passes = day > 0 ? lightOf(state)[at]!.dailyLight / day : 0;
  const fixer = (par: number): CarbonFixer => plantFixer(plant, par, { supply: 1 }, DEFAULT_CONFIG.plants);
  const { capacity, co2HalfSaturation, bicarbonateAffinity } = fixer(Number.MAX_VALUE);
  const lit = lightByHour.reduce((sum, par) => sum + fixer(par * passes).capacity / capacity, 0);
  const carbon = water > 0 ? usableCarbon(inorganicCarbon(co2, getDkh(kh, water)), bicarbonateAffinity) : 0;
  const { supply, tau } = floraPace(plantTraits(plant.species), temperature);
  return least({ light: lit / FULL_DAY, co2: carbon / (carbon + co2HalfSaturation), temp: supply / tau });
}

const READ_AS: Record<keyof NutrientVector, ReadingId> = { nitrate: 'no3', phosphate: 'po4', potassium: 'k', iron: 'fe' };

/** The plant food whose store rules its growth: the one its leaf runs shortest of. */
function lacks({ plants }: SimulationState, at: number): ReadingId {
  const { budget, species } = plants[at]!;
  const limits = droopLimits(budget, plantParams(species, DEFAULT_CONFIG.plants));
  return least(Object.fromEntries((Object.keys(READ_AS) as (keyof NutrientVector)[]).map((store) => [READ_AS[store], limits[store]])));
}

/** Every harm the engine charges, by its name for it. */
export const HARM_AT: Record<string, Harm> = {
  ammonia: { reading: 'nh3', organ: 'gills' },
  nitrite: { reading: 'no2', organ: 'gills' },
  nitrate: { reading: 'no3', organ: 'gills', leaf: 'leaves' },
  co2: { reading: 'co2', organ: 'gills' },
  oxygen: { reading: 'o2', organ: 'gills' },
  ph: { reading: 'ph', organ: 'skin', leaf: 'leaves' },
  gh: { reading: 'gh', organ: 'skin', leaf: 'leaves' },
  shell: { reading: 'kh', organ: 'skin' },
  temperature: { reading: 'temp', organ: 'body' },
  age: { reading: null },
  starvation: { reading: 'food', organ: 'reserve', leaf: 'base' },
  waterLevel: { reading: 'level', organ: 'tail' },
  flow: { reading: 'filter_flow', organ: 'tail' },
  light: { reading: 'light', leaf: 'crown' },
  nutrients: { reading: lacks, leaf: 'leaves' },
};

/** The reading a harm to one of a species is put right by: its own, or for a plant's hunger and its lack of food whatever it runs shortest of. */
export function readingBehind(harm: string, species: Species, tank: Lived): ReadingId | null {
  const id = memberOf(tank, species);
  const at = tank.state.plants.findIndex((plant) => plant.id === id);
  const reading = harm === 'starvation' && !isAnimal(species) ? hungersFor : (HARM_AT[harm]?.reading ?? null);
  return typeof reading === 'function' ? reading(tank.state, at) : reading;
}

/** The parts, as they are named under the drawing. */
export const ORGANS: Record<Organ, string> = { gills: 'the gills', skin: 'the skin', body: 'the whole body', reserve: 'the reserve', tail: 'the fins it swims by' };
export const LEAF_PLACES: Record<LeafPlace, string> = { crown: 'the top of its leaves', leaves: 'the leaves', base: 'the reserve at its foot' };
