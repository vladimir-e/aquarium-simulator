import {
  COLONY_SPECIES_DATA,
  FISH_SPECIES_DATA,
  PLANT_SPECIES_DATA,
  animalLength,
  colonyMass,
  fishLength,
  fishMass,
  fishSize,
  growthFormOf,
  headCount,
  isColonySpecies,
  sizeOf,
  type ColonyFood,
  type ColonySpecies,
  type FishSpecies,
  type GrowthForm,
  type PlantSpecies,
  type SimulationState,
} from '../../index.js';
import { drawingOf, isAnimal, type Species } from '../draw/catalogue.js';
import { capital, listed } from '../figures.js';
import { lightOf } from '../lenses/limits.js';

const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];
const inWords = (count: number): string => WORDS[count] ?? `${count}`;

const CM_PER_INCH = 2.54;
export const sayLength = (cm: number): string => `${(cm / CM_PER_INCH).toFixed(1)} in`;
export const sayGrams = (grams: number): string => `${grams >= 9.95 ? Math.round(grams) : grams >= 0.095 ? grams.toFixed(1) : grams.toFixed(2)} g`;

const GROWN = 95;
const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;

/** The animals here some fish have a mouth wide enough for, by what they are called. */
function preyOf(species: FishSpecies, { fish, colonies }: SimulationState): string[] {
  const reach = FISH_SPECIES_DATA[species].gape * Math.max(...fish.filter((one) => one.species === species).map(fishLength));
  const smaller = new Set(fish.filter((one) => one.species !== species && fishLength(one) < reach).map((one) => drawingOf(one.species).many));
  return [...smaller, ...colonies.filter((one) => animalLength(one.species, COLONY_SPECIES_DATA[one.species].meanSize) < reach).map((one) => drawingOf(one.species).many)].map((name) => `the ${name}`);
}

function ofFish(species: FishSpecies, state: SimulationState): string {
  const own = state.fish.filter((one) => one.species === species);
  const [grams, size] = [own.reduce((sum, one) => sum + fishMass(one), 0), mean(own.map(fishSize))];
  const longest = Math.max(...own.map(fishLength));
  const all = state.fish.reduce((sum, one) => sum + fishMass(one), 0);
  const kinds = new Set(state.fish.map((one) => one.species)).size;
  const isOne = own.length === 1;
  const share = kinds > 1 && grams / all > 0.5 ? `, ${Math.round((100 * grams) / all)}% of all the fish here by weight` : '';
  const grows = size < GROWN ? `${isOne ? 'It is' : 'They are'} still growing, at ${Math.round(size)}% of full length` : `${isOne ? 'It is' : 'They are'} full grown`;
  const { gape } = FISH_SPECIES_DATA[species];
  const prey = preyOf(species, state);
  const mouth = `a mouth for anything under ${sayLength(gape * longest)}`;
  const hunts = prey.length > 0 ? `and ${isOne ? 'has' : 'have'} ${mouth}: here that is ${listed(prey)}` : `and ${isOne ? 'has' : 'have'} ${mouth}, which here is only fry`;
  return `${isOne ? `One, ${sayGrams(grams)} and ${sayLength(longest)} long` : `${inWords(own.length)} of them, ${sayGrams(grams)} together`}${share}. ${grows}, ${hunts}.`;
}

const EATS: Record<ColonyFood, string> = {
  food: 'leftover food',
  film: 'the film on the glass and the leaves',
  carrion: 'the dead',
  waste: 'droppings',
  mulm: 'the mulm in the bed',
  debris: 'the dirt in the filter',
};

/** A food a species finds this many times as easily as another is what it lives on. */
const FAR_EASIER = 8;

function ofColony(species: ColonySpecies, { colonies }: SimulationState): string {
  const colony = colonies.find((one) => one.species === species)!;
  const { diet, recruitment, meanSize } = COLONY_SPECIES_DATA[species];
  const foods = (Object.entries(diet) as [ColonyFood, number][]).sort((a, b) => a[1] - b[1]);
  const [best, next] = foods as [(typeof foods)[number], (typeof foods)[number]];
  const lives = next[1] > best[1] * FAR_EASIER ? `${EATS[best[0]]}, and on little else` : `${EATS[best[0]]} and ${EATS[next[0]]}, then on what lies about`;
  const breeds = recruitment > 0 ? 'They breed here for as long as there is food and room' : 'Their young never live in fresh water, so only you add to them';
  const count = Math.round(headCount(colony));
  return `About ${count}, ${sayGrams(colonyMass(colony))} together, each counted at ${sayLength(animalLength(species, meanSize))}. They live on ${lives}. ${breeds}.`;
}

const STANDS: Record<GrowthForm, readonly [many: string, one: string]> = {
  carpet: ['patches of carpet', 'patch of carpet'],
  rosette: ['crowns', 'crown'],
  attached: ['clumps, held to wood or stone', 'clump, held to wood or stone'],
};

/** PAR a species is rated to live on that makes it a shade plant, and one that wants a bright lamp. */
const [SHADE, BRIGHT] = [12, 25];

function ofPlant(species: PlantSpecies, state: SimulationState): string {
  const own = state.plants.flatMap((plant, i) => (plant.species === species ? [{ plant, light: lightOf(state)[i]! }] : []));
  const { tolerableLight: [dim], growthForm } = PLANT_SPECIES_DATA[species];
  const { rootShare } = growthFormOf(species);
  const size = mean(own.map(({ plant }) => sizeOf(plant)));
  const count = own.length;
  const kind = dim <= SHADE ? 'A shade plant' : dim >= BRIGHT ? 'It wants a bright lamp' : 'It wants a middling lamp';
  const needs = dim <= SHADE ? `${kind}, content on ${dim} PAR` : `${kind}, ${dim} PAR at the least`;
  const feeds = rootShare === 0 ? 'It feeds from the water alone, so a missed dose reaches it first' : `It takes ${Math.round(100 * rootShare)}% of its food through its roots, so what lies in the bed counts as much as the bottle`;
  return `${inWords(count)} ${STANDS[growthForm][count === 1 ? 1 : 0]}, ${size >= GROWN ? 'full grown' : `${Math.round(size)}% grown${count > 1 ? ' on average' : ''}`}. ${needs}. ${feeds}.`;
}

/** What a species is in this tank, in a few plain sentences off its state and the engine's own data on the species. */
export const aboutSpecies = (species: Species, state: SimulationState): string =>
  capital(isColonySpecies(species) ? ofColony(species, state) : isAnimal(species) ? ofFish(species as FishSpecies, state) : ofPlant(species as PlantSpecies, state));
