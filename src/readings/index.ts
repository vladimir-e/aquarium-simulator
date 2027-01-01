import {
  ALGAE,
  COLONY_SPECIES,
  COLONY_SPECIES_DATA,
  ORGANIC_POOLS,
  STOCKS,
  bloomCoverage,
  colonyMass,
  countFry,
  filterFlow,
  fishMass,
  fishParams,
  floorCover,
  floorLight,
  floorShade,
  freeAmmoniaPpm,
  getDgh,
  getDkh,
  getPh,
  getPpm,
  guildIn,
  guildPopulation,
  kindPopulation,
  sizeOf,
  stockHeld,
  wellFed,
  type AlgaeKind,
  type Colony,
  type ColonySpecies,
  type NutrientForm,
  type OrganicPool,
  type OrganicStock,
  type Resources,
  type SimulationState,
  type StockKey,
} from '../simulation/index.js';

export {
  DEPLETED_PPM,
  EMPTY_TABS,
  SICK_LOSS_PER_DAY,
  bandsFor,
  edgesFor,
  type AnimalSpecies,
  type Band,
  type Bands,
  type Edge,
  type Edges,
  type Household,
  type Range,
  type Side,
} from './bands.js';
export { isCycled } from './biofilter.js';
export { plantingStores, type LowestStore, type PlantingStores, type PoolStores } from './stores.js';
export {
  ledger,
  passHour,
  replay,
  type BeforeHour,
  type Ledger,
  type LedgerRow,
  type PassedHour,
  type ReplayOptions,
} from './ledger.js';

/** One figure read off a tank, in the engine's units; null where the tank has nothing to read it off. */
export interface Reading {
  name: string;
  unit: string;
  read: (state: SimulationState) => number | null;
}

const mean = (values: number[]): number | null =>
  values.length === 0 ? null : values.reduce((sum, v) => sum + v, 0) / values.length;

/** Of the water itself, so null where the tank has dried out. */
const inWater =
  (read: (resources: Resources) => number) =>
  ({ resources }: SimulationState): number | null =>
    resources.water > 0 ? read(resources) : null;

const titled = (stock: StockKey): Pick<Reading, 'name' | 'unit'> => ({ name: STOCKS[stock].name, unit: STOCKS[stock].unit });

const grams = (state: SimulationState, pool: OrganicStock): number => stockHeld(state, pool).grams;

/** What a pool of organic matter weighs. */
const weight = (pool: OrganicStock): Reading & { read: (state: SimulationState) => number } => ({ ...titled(pool), read: (s) => grams(s, pool) });

/** A mass dissolved in the water, as its concentration. */
const ppm = (stock: 'nitrite' | NutrientForm): Reading => ({ name: STOCKS[stock].name, unit: 'ppm', read: inWater((r) => getPpm(r[stock], r.water)) });

/** What lies about the tank with rotting ahead of it, but for the bodies. */
export const ROTTING = ORGANIC_POOLS.filter((pool): pool is Exclude<OrganicPool, 'carrion'> => pool !== 'carrion');

type ColonyReadingId = `${ColonySpecies}_mass` | `${ColonySpecies}_condition`;

const colonyReadings = Object.fromEntries(
  COLONY_SPECIES.flatMap((species): [ColonyReadingId, Reading][] => {
    const name = COLONY_SPECIES_DATA[species].name.toLowerCase();
    const colony = (s: SimulationState): Colony | undefined => s.colonies.find((c) => c.species === species);
    return [
      [
        `${species}_mass`,
        {
          name: `${name} mass`,
          unit: 'g',
          read: (s): number | null => {
            const held = colony(s);
            return held === undefined ? null : colonyMass(held);
          },
        },
      ],
      [`${species}_condition`, { name: `${name} cond`, unit: '%', read: (s): number | null => colony(s)?.condition ?? null }],
    ];
  })
) as Record<ColonyReadingId, Reading>;

const bloom = (kind: AlgaeKind): { name: string; unit: string; read: (state: SimulationState) => number } => ({
  name: ALGAE[kind].name.toLowerCase(),
  unit: '/100',
  read: (s) => bloomCoverage(s, kind),
});

/** Everything read off a tank over time, by id. */
export const READINGS = {
  temp: { ...titled('temperature'), read: (s: SimulationState): number => s.resources.temperature },
  nh3: { name: 'NH₃ free', unit: 'ppm', read: inWater(freeAmmoniaPpm) },
  tan: ppm('ammonia'),
  no2: ppm('nitrite'),
  /** Every ammonia oxidiser together, the two kinds after it. */
  aob: { name: 'AOB', unit: 'units', read: (s: SimulationState): number => guildPopulation(s.resources, 'aob') },
  nitrosomonas: { name: 'Nitrosomonas', unit: 'units', read: (s: SimulationState): number => kindPopulation(s.resources, 'nitrosomonas') },
  comammox: { name: 'comammox', unit: 'units', read: (s: SimulationState): number => kindPopulation(s.resources, 'comammox') },
  media_aob: { name: 'AOB on media', unit: 'units', read: (s: SimulationState): number => guildIn(s.resources, 'aob', 'media') },
  nob: { name: 'NOB', unit: 'units', read: (s: SimulationState): number => guildPopulation(s.resources, 'nob') },
  media_nob: { name: 'NOB on media', unit: 'units', read: (s: SimulationState): number => guildIn(s.resources, 'nob', 'media') },
  no3: ppm('nitrate'),
  po4: ppm('phosphate'),
  k: ppm('potassium'),
  fe: ppm('iron'),
  o2: { ...titled('oxygen'), read: inWater((r) => r.oxygen) },
  co2: { ...titled('co2'), read: inWater((r) => r.co2) },
  ph: { name: 'pH', unit: '', read: inWater(getPh) },
  /** Below 0 where free acid has outrun the buffer. */
  kh: { name: STOCKS.kh.name, unit: 'dKH', read: inWater((r) => getDkh(r.kh, r.water)) },
  gh: { name: STOCKS.gh.name, unit: 'dGH', read: inWater((r) => getDgh(r.gh, r.water)) },
  level: { name: 'water level', unit: '%', read: (s: SimulationState): number => (100 * s.resources.water) / s.tank.capacity },
  light: { name: 'PAR at bed', unit: 'PAR', read: (s: SimulationState): number => s.resources.light },
  food: weight('food'),
  waste: weight('waste'),
  bodies: weight('carrion'),
  mulm: { ...titled('mulm'), read: (s: SimulationState): number | null => (s.equipment.substrate.type === 'none' ? null : grams(s, 'mulm')) },
  /** What the filter's media have trapped. */
  debris: weight('debris'),
  /**
   * Everything lying about the tank with rotting ahead of it, wherever it has
   * come to rest: food never eaten, the waste still in the water, the bed's
   * mulm and the filter's debris. Bodies are counted apart — they are what a
   * fouled tank leaves, not what fouls it.
   */
  rotting: {
    name: 'rotting',
    unit: 'g',
    read: (s: SimulationState): number =>
      ROTTING.reduce((sum, pool) => sum + grams(s, pool), 0),
  },
  filter_flow: { name: 'filter flow', unit: 'L/h', read: ({ equipment, tank }: SimulationState): number => filterFlow(equipment.filter, tank.capacity) },
  plants: { name: 'plants', unit: '#', read: (s: SimulationState): number => s.plants.length },
  /** Units that died in the tank's life: not those pulled, nor what a trim took. */
  plants_died: {
    name: 'plants died',
    unit: '#',
    read: ({ deaths }: SimulationState): number => deaths.plants.count,
  },
  plant_size: { name: 'plant size Σ', unit: '%', read: (s: SimulationState): number => s.plants.reduce((sum, p) => sum + sizeOf(p), 0) },
  cover: {
    name: 'floor cover',
    unit: '×',
    read: (s: SimulationState): number | null => (s.plants.length === 0 ? null : floorCover(s.plants, s.tank.capacity)),
  },
  shade: {
    name: 'floor shade',
    unit: '',
    read: (s: SimulationState): number | null =>
      s.plants.length === 0 ? null : floorShade(s.plants, s.tank.capacity),
  },
  floor_par: { name: 'floor PAR', unit: 'PAR', read: (s: SimulationState): number => floorLight(s) },
  plant_cond: { name: 'plant cond', unit: '%', read: (s: SimulationState): number | null => mean(s.plants.map((p) => p.condition)) },
  /** Every fish, fry among them. */
  fish: { name: 'fish', unit: '#', read: (s: SimulationState): number => s.fish.length },
  /** Fish that died in the tank's life, and colonies that died out: not those taken out. */
  animals_died: {
    name: 'animals died',
    unit: '#',
    read: ({ deaths }: SimulationState): number => deaths.fish.count + deaths.colonies.count,
  },
  fry: { name: 'fry', unit: '#', read: (s: SimulationState): number => countFry(s.fish) },
  fish_health: { name: 'fish health', unit: '%', read: (s: SimulationState): number | null => mean(s.fish.map((f) => f.health)) },
  fish_mass: { name: 'fish mass mean', unit: 'g', read: (s: SimulationState): number | null => mean(s.fish.map(fishMass)) },
  fish_reserve: {
    name: 'fish reserve',
    unit: '%',
    read: (s: SimulationState): number | null => mean(s.fish.map((f) => 100 * wellFed(f.budget, fishParams(f)))),
  },
  ...colonyReadings,
  green_water: bloom('greenWater'),
  film: bloom('film'),
} satisfies Record<string, Reading>;

export type ReadingId = keyof typeof READINGS;

export const READING_IDS = Object.keys(READINGS) as ReadingId[];

/** The reading each kind of bloom is recorded under. */
export const BLOOM_READING = { greenWater: 'green_water', film: 'film' } as const satisfies Record<AlgaeKind, ReadingId>;
