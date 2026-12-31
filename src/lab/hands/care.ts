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
  getMaxFishMass,
  grownLength,
  headCount,
  onTheGlass,
  shopSize,
  sizeOf,
  totalFishMass,
  type Action,
  type ActionType,
  type Colony,
  type ColonySpecies,
  type FishSex,
  type FishSpecies,
  type PlantSpecies,
  type RinseWater,
  type SimulationState,
} from '../../index.js';
import { fahrenheit, LITERS_PER_GALLON } from '../figures.js';
import { READINGS } from '../../readings/index.js';
import { drawingOf, type Species } from '../draw/catalogue.js';
import { act, actAll, hand, keptAs, percent, picks, type Hand, type Option } from './hand.js';
import { hasMedia } from './devices.js';

const counted = (species: Species, count: number): string => {
  const { one, many } = drawingOf(species);
  return `${count} ${count === 1 ? one : many}`;
};

const speciesPicks = <S, V extends Species>(species: readonly V[], chosen: V, to: (species: V) => S): Option<S>[] =>
  species.map((each) => ({ label: drawingOf(each).many, species: each, chosen: each === chosen, to: to(each) }));

const heldKinds = <V extends Species>(held: readonly { species: V }[]): V[] => [...new Set(held.map(({ species }) => species))];
const ofKind = <T extends { species: Species }>(held: readonly T[], species: Species): T[] => held.filter((one) => one.species === species);

const them = (count: number): string => (count === 1 ? 'it' : 'them');
const gallons = (liters: number): string => `${(liters / LITERS_PER_GALLON).toFixed(1)} gal`;
const round = (value: number, step: number): number => Math.round(value / step) * step;

/** A share of the fish's weight that feeds them for a day, where no keeper says otherwise. */
const DAILY_SHARE = 0.01;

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

const tooMany = ({ tank }: SimulationState): string => `That is more than fits: this tank holds ${(getMaxFishMass(tank.capacity) / 1000).toFixed(1)} kg of animals at most.`;

const PICKED_STEP = 0.05;

/** The least of a colony that is one animal, as a share on the slider. */
function leastPicked(colonies: readonly Colony[], species: ColonySpecies): number {
  const heads = headCount(colonies.find((colony) => colony.species === species)!);
  return Math.min(1, Math.ceil(1 / heads / PICKED_STEP) * PICKED_STEP);
}

const hasBed = ({ equipment }: SimulationState): boolean => equipment.substrate.type !== 'none';

export const CARE: Record<ActionType, Hand> = {
  feed: hand<{ grams: number }>({
    name: 'Feed',
    start: ({ fish, colonies }, keeper) => {
      if (fish.length + colonies.length === 0) return 'nobody to feed';
      const kept = keptAs(keeper, 'feed');
      const daily = kept && 'amount' in kept ? kept.amount : totalFishMass(fish) * (kept?.shareOfStock ?? DAILY_SHARE);
      return { grams: Math.max(0.01, round(daily, 0.01)) };
    },
    do: (state, { grams }) => act(state, { type: 'feed', amount: grams }),
    title: ({ grams }) => `Feed ${grams.toFixed(2)} g`,
    button: () => 'Feed them',
    note: () => 'What is not eaten rots in the water and comes back as ammonia.',
    controls: ({ grams }, { fish }) => [
      {
        kind: 'amount',
        label: 'Food',
        value: grams,
        min: 0.01,
        max: Math.max(0.5, round(totalFishMass(fish) * 0.08, 0.1)),
        step: 0.01,
        says: `${grams.toFixed(2)} g`,
        to: (value) => ({ grams: value }),
      },
    ],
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
    note: ({ vacuum }) =>
      vacuum > 0
        ? `Bacteria, film, food and waste stay. The gravel vac takes ${percent(vacuum)} of the mulm in the bed.`
        : 'Bacteria, film, food and waste stay where they are.',
    controls: ({ share, vacuum }, state) => [
      {
        kind: 'amount',
        label: 'Water out',
        value: share,
        min: 0,
        max: WATERLINE_STOPS.at(-1)!,
        step: 0.05,
        says: gallons(state.resources.water * share),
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
    start: ({ resources, tank }) => (resources.water / tank.capacity > 0.9995 ? 'full' : {}),
    do: (state) => act(state, { type: 'topOff' }),
    refusal: () => 'The tank is full to the brim.',
    title: (_, { resources, tank }) => `Top off with ${gallons(tank.capacity - resources.water)}`,
    button: () => 'Top it off',
    note: (_, { environment }) =>
      `Tap water at ${fahrenheit(environment.tapWaterTemperature).toFixed(0)} °F makes up what has evaporated. Nothing dissolved leaves, it is only thinned.`,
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
    note: () => 'An all-in-one bottle: nitrate, phosphate, potassium and iron. What the plants leave, the film gets.',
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
    note: () => 'Film on the stones and the bed stays, and spreads back. What comes off is loose in the water and rots there.',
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
      `None is past ${to}% of its full size. The largest stands at ${Math.floor(Math.max(0, ...(species ? ofKind(plants, species) : plants).map(sizeOf)))}%.`,
    title: ({ to, species }) => `Trim ${species ? `the ${drawingOf(species).many}` : 'the plants'} to ${to}%`,
    button: () => 'Trim them',
    note: () => 'Everything over the line is cut and leaves the tank, with what it had stored.',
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

  addFish: hand<{ species: FishSpecies; count: number; sex: FishSex | null; size: number }>({
    name: 'Add fish',
    start: () => ({ species: 'neon_tetra', count: 6, sex: null, size: shopSize('neon_tetra') }),
    do: (state, { species, count, sex, size }) =>
      actAll(state, Array.from({ length: count }, (): Action => ({ type: 'addFish', species, size, ...(sex && { sex }) }))),
    refusal: tooMany,
    title: ({ species, count }) => `Add ${counted(species, count)}`,
    button: ({ count }) => `Put ${them(count)} in`,
    note: ({ count }) => `${count === 1 ? 'One more mouth' : `${count} more mouths`} the filter has never met. Its bacteria take days to grow into the load.`,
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
          says: `${(((size / 100) * grownLength(species)) / 2.54).toFixed(1)} in`,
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
    note: () => 'A female takes the brood she carries with her.',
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
    note: () => 'Every fry goes. The young fish past that size and the grown ones stay.',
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
    note: () => 'With everything they have not yet given up to the water.',
    controls: () => [],
    moves: ['bodies', 'waste', 'ammonia', 'freeAmmonia', 'nitrite', 'oxygen'],
    follow: () => 'ammonia',
  }),

  addColony: hand<{ species: ColonySpecies; count: number }>({
    name: 'Add snails or shrimp',
    start: () => ({ species: 'cherry_shrimp', count: 10 }),
    do: (state, { species, count }) => act(state, { type: 'addColony', species, count }),
    refusal: tooMany,
    title: ({ species, count }) => `Add ${counted(species, count)}`,
    button: ({ count }) => `Put ${them(count)} in`,
    note: ({ species }) =>
      COLONY_SPECIES_DATA[species].recruitment > 0
        ? 'They breed here, as far as the food and the room go. Fish that can swallow one will.'
        : 'They work on film and do not breed in fresh water. Fish that can swallow one will.',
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
    note: ({ share }) => (share === 1 ? 'All of them, so none are left to breed back.' : 'The rest breed back as far as the food and the room go.'),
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
    refusal: (_, { species, count }) => `There is no floor left for ${count === 1 ? `another ${drawingOf(species).one}` : `${count} more ${drawingOf(species).many}`} once grown.`,
    title: ({ species, count }) => `Plant ${counted(species, count)}`,
    button: ({ count }) => `Plant ${them(count)}`,
    note: ({ species }) => `Wants ${PLANT_SPECIES_DATA[species].tolerableLight.join(' to ')} PAR on its leaves, and each claims the floor it will cover once grown.`,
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
        : 'The roots bring up the bed: its mulm goes into the water, and the bacteria there are lost.',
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
    note: () => 'Food for plants that feed by the root. The rest leaks into the water over weeks.',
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
        ? 'The dirt goes and most of the bacteria hold on.'
        : 'The dirt goes, and the chlorine takes most of the bacteria with it.',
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
    note: () => 'New media come clean and bare. The bacteria on the old go out with them.',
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
        ? `Bottled ammonia is for a tank with nobody in it. ${ppm} ppm burns gills.`
        : 'Bottled ammonia feeds the bacteria of a tank that has no fish yet, so they are there when the fish come.',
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
