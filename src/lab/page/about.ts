import {
  COLONY_SPECIES_DATA,
  DEFAULT_CONFIG,
  FISH_SPECIES_DATA,
  PLANT_SPECIES_DATA,
  animalLength,
  colonyMass,
  fishLength,
  fishLifeStage,
  fishMass,
  fishSize,
  formShares,
  growthFormOf,
  headCount,
  isColonySpecies,
  plantFeeder,
  preyVulnerability,
  sizeOf,
  tankPools,
  type ColonyFood,
  type ColonySpecies,
  type Fish,
  type FishSpecies,
  type GrowthForm,
  type PlantSpecies,
  type SimulationState,
} from '../../index.js';
import { drawingOf, isAnimal, type Species } from '../draw/catalogue.js';
import { DAY, capital, lasting, listed, mean, total, uncapital } from '../figures.js';
import { lastDayOf, preyedOn, sayPreyed, type Lived } from '../lenses/condition.js';
import { livesOn } from '../lenses/limits.js';

const NUMBERS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];
const inWords = (count: number): string => NUMBERS[count] ?? `${count}`;

const CM_PER_INCH = 2.54;
export const sayLength = (cm: number): string => `${(cm / CM_PER_INCH).toFixed(1)} in`;
export const sayGrams = (grams: number): string => `${grams >= 9.95 ? Math.round(grams) : grams >= 0.095 ? grams.toFixed(1) : grams.toFixed(2)} g`;

const GROWN = 95;

/** The share of itself a fish has to gain or burn in a day to be growing or wasting. */
const SHOWS = 1e-5;

/** Which way some fish are going by what their last day did to their bodies. */
function goingOf(own: readonly Fish[], tank: Lived): string {
  const grew = own.map((fish) => total(lastDayOf(tank, fish.species, fish.id).map((fare) => fare.grew ?? 0)));
  const [growing, wasting] = [grew.filter((share) => share > SHOWS).length, grew.filter((share) => share < -SHOWS).length];
  if (wasting === own.length) return ' and wasting, burning flesh to live';
  if (wasting > 0) return `, ${wasting} of them wasting`;
  if (growing === own.length) return ' and still growing';
  if (growing > 0) return `, ${growing} of them still growing`;
  return own.some(({ species, id }) => lastDayOf(tank, species, id).length > 0) ? ' and no longer growing' : '';
}

function sizeSays(own: readonly Fish[], tank: Lived, who: string): string {
  const sizes = own.map(fishSize);
  const isGrown = Math.min(...sizes) >= GROWN;
  const going = goingOf(own, tank);
  const is = isGrown ? 'full grown' : `at ${Math.round(mean(sizes))}% of full length${own.length > 1 ? ' on average' : ''}`;
  return `${who} ${own.length === 1 ? 'is' : 'are'} ${is}${isGrown && going.includes('growing') ? '' : going}`;
}

/** The share of those they reach that fish catch, under which one is too quick to be prey. */
const CAUGHT = 0.01;

/** What of the fish and colonies here fits a mouth, and which of it is slow enough to end there. */
function preyOf(species: FishSpecies, reach: number, { fish, colonies }: SimulationState): { caught: string[]; quick: string[] } {
  const fits = fish.filter((one) => fishLength(one) < reach);
  const isFry = (one: Fish): boolean => fishLifeStage(one) === 'fry';
  const isCaught = (one: Fish): boolean => preyVulnerability(fishSize(one), DEFAULT_CONFIG.livestock) >= CAUGHT;
  const named = (some: readonly Fish[]): string[] => [...new Set(some.map((one) => (one.species === species ? 'the smaller of their own' : `the ${drawingOf(one.species).many}`)))];
  const older = fits.filter((one) => !isFry(one));
  const crews = colonies.filter((one) => animalLength(one.species, COLONY_SPECIES_DATA[one.species].meanSize) < reach).map((one) => `the ${drawingOf(one.species).many}`);
  const caught = [...(fits.some(isFry) ? ['the fry'] : []), ...named(older.filter(isCaught)), ...crews];
  return { caught, quick: named(older.filter((one) => !isCaught(one))).filter((name) => !caught.includes(name)) };
}

function mouthSays(species: FishSpecies, reach: number, state: SimulationState, isOne: boolean): string | null {
  const { caught, quick } = preyOf(species, reach, state);
  const mouth = `${isOne ? 'Its' : 'The largest'} mouth takes anything under ${sayLength(reach)}`;
  if (caught.length > 0) return `${mouth}: here that is ${listed(caught)}`;
  return quick.length > 0 ? `${mouth}, and ${listed(quick)} would fit but are too quick for it` : null;
}

function ofFish(species: FishSpecies, tank: Lived): string {
  const { state } = tank;
  const own = state.fish.filter((one) => one.species === species);
  const [fry, older] = [own.filter((one) => fishLifeStage(one) === 'fry'), own.filter((one) => fishLifeStage(one) !== 'fry')];
  const grams = total(own.map(fishMass));
  const longest = Math.max(...own.map(fishLength));
  const all = total(state.fish.map(fishMass));
  const kinds = new Set(state.fish.map((one) => one.species)).size;
  const isOne = own.length === 1;
  const share = kinds > 1 && grams / all > 0.5 ? `, ${Math.round((100 * grams) / all)}% of all the fish here by weight` : '';
  const fryCalled = fry.length === 1 ? 'the one fry' : `the ${uncapital(inWords(fry.length))} fry`;
  const olderCalled = older.length === 1 ? 'the older one' : 'the older ones';
  const grows = older.length === 0 || fry.length === 0 ? sizeSays(own, tank, isOne ? 'It' : 'They') : `${capital(sizeSays(older, tank, olderCalled))}; ${sizeSays(fry, tank, fryCalled)}`;
  const eats = mouthSays(species, FISH_SPECIES_DATA[species].gape * longest, state, isOne);
  return `${isOne ? `One, ${sayGrams(grams)} and ${sayLength(longest)} long` : `${inWords(own.length)} of them, ${sayGrams(grams)} together`}${share}. ${grows}.${eats ? ` ${eats}.` : ''}${preySays(species, tank)}`;
}

/** How many of a species the fish here eat, as a sentence of its own. */
function preySays(species: Species, tank: Lived): string {
  const pace = sayPreyed(preyedOn(tank, species));
  return pace ? ` ${isColonySpecies(species) ? 'The fish' : 'Larger fish'} here eat ${pace}, whole, so no condition shows it.` : '';
}

export const EATS: Record<ColonyFood, string> = {
  food: 'fish food',
  film: 'the film on the glass and the leaves',
  carrion: 'the dead',
  waste: 'droppings',
  mulm: 'the mulm in the bed',
  debris: 'the dirt in the filter',
};

/** The share of what a colony ate a food has to be to be told, and how many of them are. */
const TELLING = 0.1;
const TOLD = 3;

/** What a colony ate in its last day, the most of it first. */
export function eatenBy(species: ColonySpecies, tank: Lived): [ColonyFood, number][] {
  const all = new Map<ColonyFood, number>();
  for (const { ate = {} } of lastDayOf(tank, species, species)) for (const [food, grams] of Object.entries(ate) as [ColonyFood, number][]) all.set(food, (all.get(food) ?? 0) + grams);
  return [...all].sort((a, b) => b[1] - a[1]);
}

/** What a colony lived on over its last day, or for one that has none on record what it finds soonest. */
function mealsOf(species: ColonySpecies, tank: Lived): string {
  const hours = lastDayOf(tank, species, species).length;
  if (hours === 0) {
    const [easiest] = (Object.entries(COLONY_SPECIES_DATA[species].diet) as [ColonyFood, number][]).sort((a, b) => a[1] - b[1]);
    return `Of all they eat they need the least of ${EATS[easiest![0]]} to fill up`;
  }
  const eaten = eatenBy(species, tank);
  const all = total(eaten.map(([, grams]) => grams));
  const span = `In the last ${hours >= DAY ? 'day' : lasting(hours)}`;
  if (all === 0) return `${span} they found nothing to eat`;
  const told = eaten.filter(([, grams]) => grams >= TELLING * all).slice(0, TOLD);
  const isAll = total(told.map(([, grams]) => grams)) >= (1 - TELLING / 2) * all;
  return `${span} they ate ${isAll ? '' : 'mostly '}${listed(told.map(([food]) => EATS[food]))}`;
}

function ofColony(species: ColonySpecies, tank: Lived): string {
  const colony = tank.state.colonies.find((one) => one.species === species)!;
  const { recruitment, meanSize } = COLONY_SPECIES_DATA[species];
  const breeds = recruitment > 0 ? 'They breed here for as long as there is food and room' : 'Their young never live in fresh water, so only you add to them';
  const count = Math.round(headCount(colony));
  return `About ${count}, ${sayGrams(colonyMass(colony))} together, each counted at ${sayLength(animalLength(species, meanSize))}. ${mealsOf(species, tank)}. ${breeds}.${preySays(species, tank)}`;
}

const STANDS: Record<GrowthForm, readonly [many: string, one: string]> = {
  carpet: ['patches of carpet', 'patch of carpet'],
  rosette: ['crowns', 'crown'],
  attached: ['clumps, held to wood or stone', 'clump, held to wood or stone'],
};

/** PAR a species is rated to live on that makes it a shade plant, and one that wants a bright lamp. */
const [SHADE, BRIGHT] = [12, 25];

/** The most of its need for any food a bed meets, under which roots find nothing in it. */
const BARE = 0.05;

function feedsBy(species: PlantSpecies, state: SimulationState): string {
  const { rootShare } = growthFormOf(species);
  if (rootShare === 0) return 'It feeds from the water alone, so it gets only what is dissolved there';
  const share = `${Math.round(100 * rootShare)}%`;
  const inBed = Math.max(...Object.values(formShares(tankPools(state)[1], plantFeeder(species))));
  return inBed < BARE ? `It is made to feed ${share} through its roots, and this bed has nothing for them` : `It feeds ${share} through its roots, from what lies in the bed, and the rest from the water`;
}

function ofPlant(species: PlantSpecies, state: SimulationState): string {
  const sizes = state.plants.filter((plant) => plant.species === species).map(sizeOf);
  const { tolerableLight: [dim], growthForm } = PLANT_SPECIES_DATA[species];
  const count = sizes.length;
  const kind = dim <= SHADE ? 'A shade plant' : dim >= BRIGHT ? 'It wants a bright lamp' : 'It wants a middling lamp';
  const grown = Math.min(...sizes) >= GROWN ? 'full grown' : `${Math.round(mean(sizes))}% grown${count > 1 ? ' on average' : ''}`;
  return `${inWords(count)} ${STANDS[growthForm][count === 1 ? 1 : 0]}, ${grown}. ${kind}: ${livesOn(species, state).toFixed(0)} PAR keeps it alive${state.equipment.light.enabled ? `, burning ${state.equipment.light.schedule.duration} hours a day` : ''}. ${feedsBy(species, state)}.`;
}

/** What a species is in this tank, in a few plain sentences off its state, its last day and the engine's own data on the species. */
export const aboutSpecies = (species: Species, tank: Lived): string =>
  capital(isColonySpecies(species) ? ofColony(species, tank) : isAnimal(species) ? ofFish(species as FishSpecies, tank) : ofPlant(species as PlantSpecies, tank.state));
