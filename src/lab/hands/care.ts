import {
  COLONY_SPECIES,
  COLONY_SPECIES_DATA,
  FISH_SPECIES_DATA,
  MAX_DOSE_ML,
  MAX_ROOT_TABS,
  MAX_STOCKED_SIZE,
  PLANT_SPECIES_DATA,
  bloomShows,
  canAddPlant,
  canDose,
  canRootTab,
  countFry,
  fishSize,
  frySize,
  grownLength,
  headCount,
  onTheGlass,
  shopSize,
  sizeOf,
  toFahrenheit,
  type Acted,
  type Action,
  type Colony,
  type ColonySpecies,
  type FishSex,
  type FishSpecies,
  type PlantSpecies,
  type RinseWater,
  type SimulationState,
} from '../../index.js';
import { gallons, inGallons } from '../figures.js';
import { RATIONS_PER_PINCH } from '../../keeper/index.js';
import { READINGS } from '../../readings/index.js';
import { inches } from '../scene/box.js';
import { drawingOf, type Species } from '../draw/catalogue.js';
import { feedingOf, gramsOf, rationOf, sayFeeding, sayFood, type Feeding } from './feeding.js';
import { act, actAll, hand, keptAs, percent, picks, type Hand, type Option } from './hand.js';
import { hasMedia } from './devices.js';
import type { CareId } from '../terms.js';

const counted = (species: Species, count: number): string => {
  const { one, many } = drawingOf(species);
  return `${count} ${count === 1 ? one : many}`;
};

const speciesPicks = <S, V extends Species>(species: readonly V[], chosen: V, to: (species: V) => S): Option<S>[] =>
  species.map((each) => ({ label: drawingOf(each).many, species: each, chosen: each === chosen, to: to(each) }));

const heldKinds = <V extends Species>(held: readonly { species: V }[]): V[] => [...new Set(held.map(({ species }) => species))];
const ofKind = <T extends { species: Species }>(held: readonly T[], species: Species): T[] => held.filter((one) => one.species === species);

const them = (count: number): string => (count === 1 ? 'it' : 'them');
const round = (value: number, step: number): number => Math.round(value / step) * step;
const within = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));

const FISH = Object.keys(FISH_SPECIES_DATA) as FishSpecies[];
const PLANTS = Object.keys(PLANT_SPECIES_DATA) as PlantSpecies[];

/** Where the waterline can be dragged to, by the share of the water that goes out. */
export const WATERLINE_STOPS = Array.from({ length: 20 }, (_, i) => (i * 5) / 100);

export const stopNear = (share: number): number =>
  WATERLINE_STOPS.reduce((a, b) => (Math.abs(b - share) < Math.abs(a - share) ? b : a));

/** Both as shares: of the water, and of the mulm in the bed. */
export interface WaterChange {
  share: number;
  vacuum: number;
}

const MOST_AT_ONCE = 30;

interface Which {
  species: Species;
  count: number;
  first: 'largest' | 'smallest' | 'weakest';
}

const FIRST = ['largest', 'smallest', 'weakest'] as const;

/** The ones a hand reaches for when it takes `count` of a species out. */
function chosen<T extends { id: string; species: Species }>(
  held: readonly T[],
  { species, count, first }: Which,
  size: (one: T) => number,
  strength: (one: T) => number
): string[] {
  const rank = first === 'weakest' ? strength : size;
  const sign = first === 'largest' ? -1 : 1;
  return ofKind(held, species)
    .sort((a, b) => sign * (rank(a) - rank(b)))
    .slice(0, count)
    .map(({ id }) => id);
}

/** % of full size, the steps a trim is set in. */
const TRIM_STEP = 5;

/** Why a tank does not take so many animals, by how many of them it would. */
function tooMany(count: number, takes: (count: number) => boolean): string {
  let [fits, over] = [0, count];
  while (over - fits > 1) {
    const middle = Math.floor((fits + over) / 2);
    if (takes(middle)) fits = middle;
    else over = middle;
  }
  return fits === 0 ? 'The tank is full. There is no room for even one more.' : `That is more than fits. There is room for ${fits} of them.`;
}

const PICKED_STEP = 0.05;

/** The least of a colony that is one animal, as a share on the slider. */
function leastPicked(colonies: readonly Colony[], species: ColonySpecies): number {
  const heads = headCount(colonies.find((colony) => colony.species === species)!);
  return Math.min(1, Math.ceil(1 / heads / PICKED_STEP) * PICKED_STEP);
}

const hasBed = ({ equipment }: SimulationState): boolean => equipment.substrate.type !== 'none';

interface Fishes {
  species: FishSpecies;
  count: number;
  sex: FishSex | null;
  size: number;
}

const addFish = (state: SimulationState, { species, count, sex, size }: Fishes): Acted =>
  actAll(state, Array.from({ length: count }, (): Action => ({ type: 'addFish', species, size, ...(sex && { sex }) })));

interface Crew {
  species: ColonySpecies;
  count: number;
}

const addColony = (state: SimulationState, { species, count }: Crew): Acted => act(state, { type: 'addColony', species, count });

/** Pinches a hand may put in at once: a tank on five times its usual food is on its way to a crash. */
const MOST_PINCHES = 5;

const LEAST_FOOD_G = 0.01;

/** So many rations, told as pinches from one on. */
const inRations = (rations: number): Feeding => (rations < RATIONS_PER_PINCH ? { type: 'feed', rations } : { type: 'feed', pinches: rations / RATIONS_PER_PINCH });

export const CARE: Record<CareId, Hand> = {
  feed: hand<Feeding>({
    name: 'Feed',
    start: (state, keeper) => {
      if (state.fish.length + state.colonies.length === 0) return 'nobody to feed';
      const kept = feedingOf(keeper);
      const grams = gramsOf(kept, state);
      if ('amount' in kept || state.fish.length === 0) return { type: 'feed', amount: Math.max(LEAST_FOOD_G, round(grams, LEAST_FOOD_G)) };
      return inRations(within(Math.round(grams / rationOf(state)), 1, MOST_PINCHES * RATIONS_PER_PINCH));
    },
    do: (state, feeding) => act(state, { type: 'feed', amount: gramsOf(feeding, state) }),
    title: (feeding, state) => `Feed ${sayFeeding(feeding, state)}`,
    button: () => 'Feed them',
    note: (feeding, state) => {
      const rots = 'What nobody eats rots and comes back as ammonia.';
      if (state.fish.length === 0) return rots;
      const rations = gramsOf(feeding, state) / rationOf(state);
      if (rations <= 1) return 'No more than the fish eat in a day, so next to none of it is left to rot.';
      return `${rations === 2 ? 'Twice' : `${rations.toFixed(Number.isInteger(rations) ? 0 : 1)} times`} what the fish eat in a day. ${rots}`;
    },
    controls: (feeding, state) => {
      const grams = gramsOf(feeding, state);
      if ('amount' in feeding) {
        const most = Math.max(0.5, Math.ceil(10 * gramsOf({ type: 'feed', pinches: MOST_PINCHES }, state)) / 10);
        return [{ kind: 'amount', label: 'Food', value: feeding.amount, min: LEAST_FOOD_G, max: most, step: LEAST_FOOD_G, says: sayFood(grams), to: (amount) => ({ type: 'feed', amount }) }];
      }
      return [
        {
          kind: 'amount',
          label: 'Food',
          value: 'pinches' in feeding ? feeding.pinches * RATIONS_PER_PINCH : 'rations' in feeding ? feeding.rations : 1,
          min: 1,
          max: MOST_PINCHES * RATIONS_PER_PINCH,
          step: 1,
          says: `${sayFeeding(feeding, state)}, ${sayFood(grams)}`,
          to: inRations,
        },
      ];
    },
    moves: ['food', 'fishFed', 'waste', 'ammonia', 'nitrite', 'oxygen'],
    follow: () => 'ammonia',
  }),

  waterChange: hand<WaterChange>({
    name: 'Change water',
    start: ({ resources }, keeper) => {
      if (resources.water <= 0) return 'no water';
      const kept = keptAs(keeper, 'waterChange');
      return { share: kept?.amount ?? 0.3, vacuum: kept?.vacuum ?? 0 };
    },
    do: (state, { share, vacuum }) => act(state, { type: 'waterChange', amount: share, vacuum: hasBed(state) ? vacuum : 0 }),
    refusal: () => 'Drag the waterline down to choose how much goes out.',
    title: ({ share }) => (share === 0 ? 'Change the water' : `Change ${percent(share)} of the water`),
    button: () => 'Change the water',
    curve: ({ share }) => `change ${percent(share)}`,
    note: ({ vacuum }) =>
      vacuum > 0
        ? `Bacteria, film, food and waste stay. The gravel vac takes ${percent(vacuum)} of the mulm.`
        : 'Bacteria, film, food and waste stay where they are.',
    controls: ({ share, vacuum }, state) => [
      {
        kind: 'amount',
        label: 'Water out',
        value: share,
        min: 0,
        max: WATERLINE_STOPS.at(-1)!,
        step: 0.05,
        says: gallons(state.resources.water * share, 1),
        to: (value) => ({ share: stopNear(value), vacuum }),
      },
      ...(hasBed(state)
        ? [
            {
              kind: 'amount' as const,
              label: 'Gravel vac',
              value: vacuum,
              min: 0,
              max: 1,
              step: 0.05,
              says: vacuum === 0 ? 'off' : `${percent(vacuum)} of the mulm`,
              to: (value: number): WaterChange => ({ share, vacuum: value }),
            },
          ]
        : []),
    ],
    nearby: ({ share, vacuum }) =>
      WATERLINE_STOPS.filter((stop) => stop !== share && stop > 0)
        .sort((a, b) => Math.abs(a - share) - Math.abs(b - share))
        .map((stop) => ({ share: stop, vacuum })),
    moves: ['nitrite', 'nitrate', 'phosphate', 'potassium', 'temperature', 'ph'],
    follow: (_, state) => ((READINGS.no2.read(state) ?? 0) >= 0.1 ? 'nitrite' : 'nitrate'),
  }),

  topOff: hand<object>({
    name: 'Top off',
    start: ({ resources, tank }) => (inGallons(tank.capacity - resources.water) < 0.05 ? 'full' : {}),
    do: (state) => act(state, { type: 'topOff' }),
    refusal: () => 'The tank is full to the brim.',
    title: (_, { resources, tank }) => `Top off with ${gallons(tank.capacity - resources.water, 1)}`,
    button: () => 'Top it off',
    note: (_, { environment }) =>
      `Tap water at ${toFahrenheit(environment.tapWaterTemperature).toFixed(0)} °F replaces what evaporated. Nothing dissolved leaves, it is only thinned.`,
    controls: () => [],
    moves: ['level', 'water', 'nitrate', 'gh', 'kh', 'temperature'],
    follow: () => 'level',
  }),

  dose: hand<{ ml: number }>({
    name: 'Dose',
    start: (state, keeper) => (canDose(state) ? { ml: keptAs(keeper, 'dose')?.amountMl ?? 2 } : 'no plants'),
    do: (state, { ml }) => act(state, { type: 'dose', amountMl: ml }),
    title: ({ ml }) => `Dose ${ml} ml of fertilizer`,
    button: () => 'Dose it',
    note: () => 'Nitrate, phosphate, potassium and iron in one bottle. What the plants leave, algae get.',
    controls: ({ ml }) => [
      { kind: 'amount', label: 'Fertilizer', value: ml, min: 0.5, max: MAX_DOSE_ML, step: 0.5, says: `${ml} ml`, to: (value) => ({ ml: value }) },
    ],
    moves: ['nitrate', 'phosphate', 'potassium', 'iron', 'plantCondition', 'film'],
    follow: () => 'phosphate',
  }),

  scrubAlgae: hand<object>({
    name: 'Scrub',
    start: (state) => (Object.values(onTheGlass(state)).some(bloomShows) ? {} : 'glass is clean'),
    do: (state) => act(state, { type: 'scrubAlgae' }),
    title: () => 'Scrub the glass',
    button: () => 'Scrub it',
    note: () => 'Film on the stones and the bed stays, and spreads back. What comes off rots in the water.',
    controls: () => [],
    moves: ['film', 'waste', 'ammonia', 'nitrate', 'oxygen', 'phosphate'],
    follow: () => 'film',
  }),

  trimPlants: hand<{ to: number; species: PlantSpecies | null }>({
    name: 'Trim',
    start: ({ plants }, keeper) => {
      if (plants.length === 0) return 'no plants';
      const largest = Math.max(...plants.map(sizeOf));
      const target = keptAs(keeper, 'trimPlants')?.targetSize ?? 75;
      const goal = largest > target ? target : largest - 10;
      return { to: Math.max(TRIM_STEP, Math.floor(goal / TRIM_STEP) * TRIM_STEP), species: null };
    },
    do: (state, { to, species }) =>
      species === null
        ? act(state, { type: 'trimPlants', targetSize: to })
        : actAll(
            state,
            ofKind(state.plants, species)
              .filter((plant) => sizeOf(plant) > to)
              .map((plant): Action => ({ type: 'trimPlants', targetSize: to, plantId: plant.id }))
          ),
    refusal: ({ plants }, { to, species }) =>
      `None is past ${to}% of its full size. The largest is at ${Math.floor(Math.max(0, ...(species ? ofKind(plants, species) : plants).map(sizeOf)))}%.`,
    title: ({ to, species }) => `Trim ${species ? `the ${drawingOf(species).many}` : 'the plants'} to ${to}%`,
    button: () => 'Trim them',
    note: () => 'What is cut leaves the tank, and the food stored in it goes too.',
    controls: ({ to, species }, { plants }) => [
      {
        kind: 'pick',
        label: 'Which',
        options: [
          { label: 'all', chosen: species === null, to: { to, species: null } },
          ...speciesPicks<{ to: number; species: PlantSpecies | null }, PlantSpecies>(heldKinds(plants), species as PlantSpecies, (each) => ({ to, species: each })),
        ],
      },
      { kind: 'amount', label: 'Down to', value: to, min: TRIM_STEP, max: 100, step: TRIM_STEP, says: `${to}% of full size`, to: (value) => ({ to: value, species }) },
    ],
    moves: ['plantSize', 'cover', 'nitrate', 'oxygen', 'co2', 'film'],
    follow: () => 'nitrate',
  }),

  addFish: hand<Fishes>({
    name: 'Add fish',
    start: () => ({ species: 'neon_tetra', count: 6, sex: null, size: shopSize('neon_tetra') }),
    do: addFish,
    refusal: (state, settings) => tooMany(settings.count, (count) => addFish(state, { ...settings, count }).state !== state),
    title: ({ species, count }) => `Add ${counted(species, count)}`,
    button: ({ count }) => `Put ${them(count)} in`,
    note: ({ count }) => `${count === 1 ? 'One more mouth' : `${count} more mouths`} the filter is not ready for. Its bacteria take days to catch up.`,
    controls: (settings) => {
      const { species, count, sex, size } = settings;
      return [
        { kind: 'pick', label: 'Fish', options: speciesPicks(FISH, species, (each) => ({ ...settings, species: each, size: shopSize(each) })) },
        { kind: 'count', label: 'How many', value: count, min: 1, max: MOST_AT_ONCE, to: (value) => ({ ...settings, count: value }) },
        {
          kind: 'pick',
          label: 'Sex',
          options: picks([null, 'male', 'female'] as const, sex, (each) => each ?? 'any', (each) => ({ ...settings, sex: each })),
        },
        {
          kind: 'amount',
          label: 'Size',
          value: size,
          min: Math.ceil(frySize(species)),
          max: MAX_STOCKED_SIZE,
          step: 1,
          says: `${inches((size / 100) * grownLength(species)).toFixed(1)} in`,
          to: (value) => ({ ...settings, size: value }),
        },
      ];
    },
    moves: ['fish', 'fishWeight', 'ammonia', 'nitrite', 'oxygen', 'food'],
    follow: () => 'ammonia',
  }),

  removeFish: hand<Which & { species: FishSpecies }>({
    name: 'Take fish out',
    start: ({ fish }) => (fish.length === 0 ? 'no fish' : { species: fish[0]!.species, count: 1, first: 'largest' }),
    do: (state, which) =>
      actAll(state, chosen(state.fish, which, fishSize, ({ health }) => health).map((fishId): Action => ({ type: 'removeFish', fishId }))),
    title: ({ species, count }) => `Take ${counted(species, count)} out`,
    button: ({ count }) => `Take ${them(count)} out`,
    note: () => 'A female takes the young she carries with her.',
    controls: (settings, { fish }) => takingOut(settings, fish),
    moves: ['fish', 'fishWeight', 'ammonia', 'nitrite', 'nitrate', 'oxygen'],
    follow: () => 'ammonia',
  }),

  sellFry: hand<object>({
    name: 'Sell the fry',
    start: ({ fish }) => (countFry(fish) === 0 ? 'no fry' : {}),
    do: (state) => act(state, { type: 'sellFry' }),
    title: (_, { fish }) => `Sell ${countFry(fish)} fry`,
    button: () => 'Sell them',
    note: () => 'Every fry goes. Fish past that size stay.',
    controls: () => [],
    moves: ['fry', 'fish', 'fishWeight', 'fishFed'],
    follow: () => 'fishWeight',
  }),

  removeBodies: hand<object>({
    name: 'Take the dead out',
    start: ({ resources }) => (resources.carrion.grams < 0.005 ? 'none dead' : {}),
    do: (state) => act(state, { type: 'removeBodies' }),
    title: () => 'Take the dead out',
    button: () => 'Take them out',
    note: () => 'What has not rotted yet never reaches the water.',
    controls: () => [],
    moves: ['bodies', 'waste', 'ammonia', 'freeAmmonia', 'nitrite', 'oxygen'],
    follow: () => 'ammonia',
  }),

  addColony: hand<Crew>({
    name: 'Add snails or shrimp',
    start: () => ({ species: 'cherry_shrimp', count: 10 }),
    do: addColony,
    refusal: (state, settings) => tooMany(settings.count, (count) => addColony(state, { ...settings, count }).state !== state),
    title: ({ species, count }) => `Add ${counted(species, count)}`,
    button: ({ count }) => `Put ${them(count)} in`,
    note: ({ species }) =>
      COLONY_SPECIES_DATA[species].recruitment > 0
        ? 'They breed here as long as there is food and room. Fish that can swallow one will.'
        : 'They eat film and do not breed in fresh water. Fish that can swallow one will.',
    controls: (settings) => [
      { kind: 'pick', label: 'Animals', options: speciesPicks(COLONY_SPECIES, settings.species, (species) => ({ ...settings, species })) },
      { kind: 'count', label: 'How many', value: settings.count, min: 1, max: 50, to: (count) => ({ ...settings, count }) },
    ],
    moves: ['crawlers', 'film', 'mulm', 'ammonia', 'nitrate', 'oxygen'],
    follow: () => 'film',
  }),

  removeColony: hand<{ species: ColonySpecies; share: number }>({
    name: 'Pick some out',
    start: ({ colonies }) =>
      colonies.length === 0 ? 'none here' : { species: colonies[0]!.species, share: Math.max(0.5, leastPicked(colonies, colonies[0]!.species)) },
    do: (state, { species, share }) => act(state, { type: 'removeColony', species, share }),
    title: ({ species, share }, { colonies }) =>
      `Take ${counted(species, Math.max(1, Math.round(share * headCount(colonies.find((colony) => colony.species === species)!))))} out`,
    button: () => 'Take them out',
    note: ({ share }) => (share === 1 ? 'All of them, so none are left to breed.' : 'The rest breed back if there is food and room.'),
    controls: ({ species, share }, { colonies }) => [
      { kind: 'pick', label: 'Animals', options: speciesPicks(heldKinds(colonies), species, (each) => ({ species: each, share: Math.max(share, leastPicked(colonies, each)) })) },
      { kind: 'amount', label: 'How many', value: share, min: leastPicked(colonies, species), max: 1, step: PICKED_STEP, says: share === 1 ? 'all' : `${percent(share)} of them`, to: (value) => ({ species, share: value }) },
    ],
    moves: ['crawlers', 'film', 'waste', 'ammonia', 'nitrate', 'oxygen'],
    follow: () => 'film',
  }),

  addPlant: hand<{ species: PlantSpecies; count: number; size: number }>({
    name: 'Plant',
    start: (state) => {
      const species = PLANTS.find((each) => canAddPlant(state, each));
      return species ? { species, count: 1, size: 50 } : 'no floor left';
    },
    do: (state, { species, count, size }) =>
      actAll(state, Array.from({ length: count }, (): Action => ({ type: 'addPlant', species, initialSize: size }))),
    refusal: (_, { species, count }) => `There is no floor left for ${count === 1 ? `another ${drawingOf(species).one}` : `${count} more ${drawingOf(species).many}`} at full size.`,
    title: ({ species, count }) => `Plant ${counted(species, count)}`,
    button: ({ count }) => `Plant ${them(count)}`,
    note: ({ species }) => `It wants ${PLANT_SPECIES_DATA[species].tolerableLight.join(' to ')} PAR on its leaves, and takes the floor it will cover once grown.`,
    controls: (settings) => [
      { kind: 'pick', label: 'Plant', options: speciesPicks(PLANTS, settings.species, (species) => ({ ...settings, species })) },
      { kind: 'count', label: 'How many', value: settings.count, min: 1, max: MOST_AT_ONCE, to: (count) => ({ ...settings, count }) },
      { kind: 'amount', label: 'Size', value: settings.size, min: 5, max: 100, step: 5, says: `${settings.size}% grown`, to: (size) => ({ ...settings, size }) },
    ],
    moves: ['plants', 'cover', 'nitrate', 'phosphate', 'oxygen', 'co2'],
    follow: () => 'nitrate',
  }),

  removePlant: hand<Which & { species: PlantSpecies }>({
    name: 'Uproot',
    start: ({ plants }) => (plants.length === 0 ? 'no plants' : { species: plants[0]!.species, count: 1, first: 'largest' }),
    do: (state, which) =>
      actAll(state, chosen(state.plants, which, sizeOf, ({ condition }) => condition).map((plantId): Action => ({ type: 'removePlant', plantId }))),
    title: ({ species, count }) => `Uproot ${counted(species, count)}`,
    button: ({ count }) => `Uproot ${them(count)}`,
    note: ({ species }) =>
      PLANT_SPECIES_DATA[species].growthForm === 'attached'
        ? 'It comes off the wood without touching the bed.'
        : 'The roots stir up the bed. Its mulm goes into the water, and the bacteria there are lost.',
    controls: (settings, { plants }) => takingOut(settings, plants),
    moves: ['plants', 'cover', 'waste', 'mulm', 'nitrate', 'ammonia'],
    follow: () => 'nitrate',
  }),

  rootTab: hand<{ count: number }>({
    name: 'Push root tabs',
    start: (state, keeper) => (canRootTab(state) ? { count: keptAs(keeper, 'rootTab')?.count ?? 2 } : 'no bed'),
    do: (state, { count }) => act(state, { type: 'rootTab', count }),
    title: ({ count }) => `Push ${count} root ${count === 1 ? 'tab' : 'tabs'} into the bed`,
    button: ({ count }) => `Push ${them(count)} in`,
    note: () => 'Food for plants that eat through their roots. The rest leaks into the water over weeks.',
    controls: ({ count }) => [{ kind: 'count', label: 'Tabs', value: count, min: 1, max: MAX_ROOT_TABS, to: (value) => ({ count: value }) }],
    moves: ['bedNitrate', 'bedPhosphate', 'bedPotassium', 'bedIron', 'nitrate', 'plantCondition'],
    follow: () => 'bedNitrate',
  }),

  filterClean: hand<{ water: RinseWater }>({
    name: 'Rinse the filter',
    start: (state, keeper) => (hasMedia(state) ? { water: keptAs(keeper, 'filterClean')?.water ?? 'tank' } : 'no filter'),
    do: (state, { water }) => act(state, { type: 'filterClean', water }),
    title: ({ water }) => `Rinse the filter in ${water} water`,
    button: () => 'Rinse it',
    note: ({ water }) =>
      water === 'tank'
        ? 'The dirt goes, and most of the bacteria stay.'
        : 'The dirt goes, and chlorine kills most of the bacteria.',
    controls: ({ water }) => [
      { kind: 'pick', label: 'Rinse in', options: picks(['tank', 'tap'] as const, water, (each) => `${each} water`, (each) => ({ water: each })) },
    ],
    moves: ['debris', 'flow', 'ammoniaBacteria', 'nitriteBacteria', 'ammonia', 'nitrite'],
    follow: () => 'nitrite',
  }),

  mediaSwap: hand<{ share: number }>({
    name: 'Replace the media',
    start: (state, keeper) => (hasMedia(state) ? { share: keptAs(keeper, 'mediaSwap')?.share ?? 0.5 } : 'no filter'),
    do: (state, { share }) => act(state, { type: 'mediaSwap', share }),
    title: ({ share }) => (share === 1 ? 'Replace all the filter media' : `Replace ${percent(share)} of the filter media`),
    button: () => 'Replace it',
    note: () => 'New media come bare. The bacteria on the old go out with them.',
    controls: ({ share }) => [
      { kind: 'amount', label: 'Media', value: share, min: 0.05, max: 1, step: 0.05, says: share === 1 ? 'all' : percent(share), to: (value) => ({ share: value }) },
    ],
    moves: ['debris', 'flow', 'ammoniaBacteria', 'nitriteBacteria', 'ammonia', 'nitrite'],
    follow: () => 'nitrite',
  }),

  doseAmmonia: hand<{ ppm: number }>({
    name: 'Dose ammonia',
    start: ({ resources }) => (resources.water > 0 ? { ppm: 1 } : 'no water'),
    do: (state, { ppm }) => act(state, { type: 'doseAmmonia', ppm }),
    title: ({ ppm }) => `Dose ${ppm} ppm of ammonia`,
    button: () => 'Dose it',
    note: ({ ppm }, { fish, colonies }) =>
      fish.length + colonies.length > 0
        ? `Bottled ammonia is for an empty tank. ${ppm} ppm burns gills.`
        : 'It feeds the bacteria while there are no fish, so they are ready when the fish come.',
    controls: ({ ppm }) => [
      { kind: 'amount', label: 'Ammonia', value: ppm, min: 0.25, max: 5, step: 0.25, says: `${ppm} ppm`, to: (value) => ({ ppm: value }) },
    ],
    moves: ['ammonia', 'freeAmmonia', 'nitrite', 'nitrate', 'ammoniaBacteria', 'nitriteBacteria'],
    follow: () => 'ammonia',
  }),
};

function takingOut<V extends Species>(settings: Which & { species: V }, held: readonly { species: V }[]): ReturnType<Hand<Which & { species: V }>['controls']> {
  const { species, count, first } = settings;
  const most = (of: V): number => ofKind(held, of).length;
  return [
    { kind: 'pick', label: 'Which', options: speciesPicks(heldKinds(held), species, (each) => ({ ...settings, species: each, count: Math.min(count, most(each)) })) },
    { kind: 'count', label: 'How many', value: count, min: 1, max: Math.max(1, most(species)), to: (value) => ({ ...settings, count: value }) },
    { kind: 'pick', label: 'First the', options: picks(FIRST, first, (each) => each, (each) => ({ ...settings, first: each })) },
  ];
}
