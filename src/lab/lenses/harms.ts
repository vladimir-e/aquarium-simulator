import {
  CARE_SHEET_PHOTOPERIOD,
  droopLimits,
  floraPace,
  getDkh,
  inorganicCarbon,
  plantFixer,
  plantParams,
  plantTraits,
  unitParams,
  usableCarbon,
  type CarbonFixer,
  type Harm,
  type NutrientVector,
  type Plant,
  type SimulationState,
} from '../../index.js';
import type { ReadingId } from '../../readings/index.js';
import { surroundingsOf } from '../bands/surroundings.js';
import type { Organ } from '../draw/anatomy.js';
import { isAnimal, type Species } from '../draw/catalogue.js';
import type { LeafPlace } from '../draw/foliage.js';
import { memberOf, type Lived } from './condition.js';
import { lightOn } from './limits.js';

/** Where a harm comes from and where it is done. */
export interface HarmPlace {
  /** The reading it is read under, for a plant what it runs shortest of; none for one nothing in the tank sets. */
  reading: ReadingId | null | ((state: SimulationState, plant: Plant) => ReadingId);
  /** The part of an animal it takes, and of a plant; left out where the engine never charges it to one, and for age, that is no fault of any part. */
  organ?: Organ;
  leaf?: LeafPlace;
}

const least = (shares: Partial<Record<ReadingId, number>>): ReadingId => (Object.entries(shares) as [ReadingId, number][]).reduce((a, b) => (b[1] < a[1] ? b : a))[0];

/** What a hungry plant has the smallest share of its fill of: the light of its day, the carbon in the water, or warmth it can feed in. */
function hungersFor(state: SimulationState, plant: Plant): ReadingId {
  const { lightByHour } = state;
  const { co2, kh, water, temperature } = state.resources;
  const day = surroundingsOf(state).light.floor.dailyLight;
  const passes = day > 0 ? lightOn(state, plant.id).dailyLight / day : 0;
  const p = unitParams(plant);
  const fixer = (par: number): CarbonFixer => plantFixer(plant, p, par, { supply: 1 });
  const { capacity, co2HalfSaturation, bicarbonateAffinity } = fixer(Number.MAX_VALUE);
  const lit = lightByHour.reduce((sum, par) => sum + fixer(par * passes).capacity / capacity, 0);
  const carbon = water > 0 ? usableCarbon(inorganicCarbon(co2, getDkh(kh, water)), bicarbonateAffinity) : 0;
  const { supply, tau } = floraPace(plantTraits(plant.species), temperature);
  return least({ light: lit / CARE_SHEET_PHOTOPERIOD, co2: carbon / (carbon + co2HalfSaturation), temp: supply / tau });
}

const READ_AS: Record<keyof NutrientVector, ReadingId> = { nitrate: 'no3', phosphate: 'po4', potassium: 'k', iron: 'fe' };

/** The plant food whose store rules its growth: the one its leaf runs shortest of. */
function lacks(_: SimulationState, { budget, species }: Plant): ReadingId {
  const limits = droopLimits(budget, plantParams(species));
  return least(Object.fromEntries((Object.keys(READ_AS) as (keyof NutrientVector)[]).map((store) => [READ_AS[store], limits[store]])));
}

/** Every harm the engine charges, by its name for it. */
export const HARM_AT: Record<Harm, HarmPlace> = {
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
export function readingBehind(harm: Harm, species: Species, tank: Lived): ReadingId | null {
  const id = memberOf(tank, species);
  const reading = harm === 'starvation' && !isAnimal(species) ? hungersFor : HARM_AT[harm].reading;
  return typeof reading === 'function' ? reading(tank.state, tank.state.plants.find((plant) => plant.id === id)!) : reading;
}

/** The parts, as they are named under the drawing. */
export const ORGANS: Record<Organ, string> = { gills: 'the gills', skin: 'the skin', body: 'the whole body', reserve: 'the reserve', tail: 'the fins it swims by' };
export const LEAF_PLACES: Record<LeafPlace, string> = { crown: 'the top of its leaves', leaves: 'the leaves', base: 'the reserve at its foot' };
