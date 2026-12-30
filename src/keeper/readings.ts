import {
  ALGAE,
  COLONY_SPECIES,
  COLONY_SPECIES_DATA,
  MG_PER_G,
  bloomCoverage,
  colonyMass,
  countFry,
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
  guildPopulation,
  sizeOf,
  wellFed,
  type AlgaeKind,
  type Colony,
  type ColonySpecies,
  type SimulationState,
  type TunableConfig,
} from '../simulation/index.js';

/** One figure read off a tank, in the engine's units; null where the tank has nothing to read it off. */
export interface Reading {
  name: string;
  unit: string;
  read: (state: SimulationState, config: TunableConfig) => number | null;
}

const mean = (values: number[]): number | null =>
  values.length === 0 ? null : values.reduce((sum, v) => sum + v, 0) / values.length;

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
  temp: { name: 'temp', unit: '°C', read: (s: SimulationState): number => s.resources.temperature },
  nh3: { name: 'NH₃ free', unit: 'ppm', read: (s: SimulationState): number => freeAmmoniaPpm(s.resources) },
  tan: { name: 'NH₃+NH₄ total', unit: 'ppm', read: (s: SimulationState): number => getPpm(s.resources.ammonia, s.resources.water) },
  no2: { name: 'NO₂', unit: 'ppm', read: (s: SimulationState): number => getPpm(s.resources.nitrite, s.resources.water) },
  aob: { name: 'AOB', unit: 'units', read: (s: SimulationState): number => guildPopulation(s.resources, 'aob') },
  media_aob: { name: 'AOB on media', unit: 'units', read: (s: SimulationState): number => s.resources.mediaAob },
  nob: { name: 'NOB', unit: 'units', read: (s: SimulationState): number => guildPopulation(s.resources, 'nob') },
  media_nob: { name: 'NOB on media', unit: 'units', read: (s: SimulationState): number => s.resources.mediaNob },
  no3: { name: 'NO₃', unit: 'ppm', read: (s: SimulationState): number => getPpm(s.resources.nitrate, s.resources.water) },
  po4: { name: 'PO₄', unit: 'ppm', read: (s: SimulationState): number => getPpm(s.resources.phosphate, s.resources.water) },
  k: { name: 'K', unit: 'ppm', read: (s: SimulationState): number => getPpm(s.resources.potassium, s.resources.water) },
  fe: { name: 'Fe', unit: 'ppm', read: (s: SimulationState): number => getPpm(s.resources.iron, s.resources.water) },
  o2: { name: 'O₂', unit: 'mg/L', read: (s: SimulationState): number => s.resources.oxygen },
  co2: { name: 'CO₂', unit: 'mg/L', read: (s: SimulationState): number => s.resources.co2 },
  ph: { name: 'pH', unit: '', read: (s: SimulationState): number => getPh(s.resources) },
  /** Below 0 where free acid has outrun the buffer. */
  kh: { name: 'KH', unit: 'dKH', read: (s: SimulationState): number => getDkh(s.resources.kh, s.resources.water) },
  gh: { name: 'GH', unit: 'dGH', read: (s: SimulationState): number => getDgh(s.resources.gh, s.resources.water) },
  level: { name: 'water level', unit: '%', read: (s: SimulationState): number => (100 * s.resources.water) / s.tank.capacity },
  light: { name: 'surface PAR', unit: 'PAR', read: (s: SimulationState): number => s.resources.light },
  food: { name: 'food', unit: 'g', read: (s: SimulationState): number => s.resources.food.grams },
  waste: { name: 'waste', unit: 'mg/L', read: (s: SimulationState): number => getPpm(s.resources.waste.grams * MG_PER_G, s.resources.water) },
  mulm: {
    name: 'mulm',
    unit: 'mg/L',
    read: ({ equipment: { substrate }, tank }: SimulationState): number | null =>
      substrate.type === 'none' ? null : getPpm(substrate.organicReserve.grams * MG_PER_G, tank.capacity),
  },
  plants: { name: 'plants', unit: '#', read: (s: SimulationState): number => s.plants.length },
  plant_size: { name: 'plant size Σ', unit: '%', read: (s: SimulationState): number => s.plants.reduce((sum, p) => sum + sizeOf(p), 0) },
  cover: {
    name: 'floor cover',
    unit: '×',
    read: (s: SimulationState): number | null => (s.plants.length === 0 ? null : floorCover(s.plants, s.tank.capacity)),
  },
  shade: {
    name: 'floor shade',
    unit: '',
    read: (s: SimulationState, { optics }: TunableConfig): number | null =>
      s.plants.length === 0 ? null : floorShade(s.plants, s.tank.capacity, optics),
  },
  floor_par: { name: 'floor PAR', unit: 'PAR', read: (s: SimulationState, { optics }: TunableConfig): number => floorLight(s, optics) },
  plant_cond: { name: 'plant cond', unit: '%', read: (s: SimulationState): number | null => mean(s.plants.map((p) => p.condition)) },
  /** Every fish, fry among them. */
  fish: { name: 'fish', unit: '#', read: (s: SimulationState): number => s.fish.length },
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
