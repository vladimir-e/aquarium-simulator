import {
  BLOOM_COVERAGE_LINE,
  BODY_LINE,
  COLONY_SPECIES,
  COLONY_SPECIES_DATA,
  FISH_SPECIES_DATA,
  HEALTHY_CONDITION,
  OXYGEN_COMFORT,
  OXYGEN_EDGE,
  alertLines,
  isColonySpecies,
  waterLevelAlertLine,
  type Colony,
  type ColonySpecies,
  type Fish,
  type FishSpecies,
  type SimulationState,
  type TunableConfig,
} from '../simulation/index.js';
import type { ReadingId } from './index.js';

export type Range = readonly [number, number];

/** Where a reading stands in a tank a fishkeeper would call kept, and how far past that is still believable. */
export interface Band {
  green: Range;
  amber: Range;
  why: string;
  /** Where the engine raises its own alarm, where that is short of amber's upper end. */
  alarm?: number;
}

/** A band for every reading that has one. */
export type Bands = Partial<Record<ReadingId, Band>>;

export type AnimalSpecies = FishSpecies | ColonySpecies;

/** As much of a tank as its bands are worked out from: who lives in it, and its size. */
export interface Household {
  fish: readonly Pick<Fish, 'species' | 'hardinessOffset'>[];
  colonies: readonly Pick<Colony, 'species'>[];
  plants: readonly unknown[];
  tank: Pick<SimulationState['tank'], 'capacity'>;
}

/** Points of condition a day an organism has to be losing to count as sick. */
export const SICK_LOSS_PER_DAY = 0.05;

/** Under this the water holds none of a nutrient: masses drain toward zero and never onto it. */
export const DEPLETED_PPM = 0.001;

/** Root tabs' worth under which a bed is empty. */
export const EMPTY_TABS = 0.05;

const ANY = Infinity;

const MG_PER_G = 1000;

/** The share of the way from full down to the engine's alert line that a waterline is watched over. */
const LEVEL_WATCHED = 0.2;

const fromFahrenheit = (degrees: number): number => ((degrees - 32) * 5) / 9;

const COLONY_CONDITION: Band = { green: [70, ANY], amber: [40, ANY], why: 'a colony under 100 thins, faster the lower it stands' };

const colonyConditions: Bands = Object.fromEntries(COLONY_SPECIES.map((species) => [`${species}_condition`, COLONY_CONDITION]));

/**
 * What a fishkeeper would accept of each reading, in the reading's own unit.
 * A figure the engine harms or alerts at is the engine's, for the most
 * sensitive animal here; a reading left out has no size that is right or wrong.
 */
export function bandsFor(household: Household, config: TunableConfig): Bands {
  const lines = alertLines(household);
  const levelLine = waterLevelAlertLine(config);
  const grams = (mgPerLitre: number): number => (mgPerLitre * household.tank.capacity) / MG_PER_G;
  return {
    temp: {
      green: [fromFahrenheit(74), fromFahrenheit(82)],
      amber: [fromFahrenheit(70), fromFahrenheit(86)],
      why: 'tropical community fish live at 74–82 °F',
    },
    nh3: {
      green: [0, lines.ammonia],
      amber: [0, 7.5 * lines.ammonia],
      alarm: lines.ammonia,
      why: 'the engine alerts past green, sooner over more sensitive livestock; several times past it animals lose health faster than they earn it',
    },
    tan: { green: [0, 0.25], amber: [0, 1], why: 'a cycled tank tests 0 on a hobby kit; 0.25 is the first colour step' },
    no2: {
      green: [0, lines.nitrite / 2],
      amber: [0, lines.nitrite],
      why: 'a cycled tank tests 0; the engine alerts past amber, sooner over more sensitive livestock',
    },
    no3: {
      green: [0, Math.min(40, lines.nitrate)],
      amber: [0, lines.nitrate],
      why: 'weekly changes keep a stocked tank under ~40 ppm; the engine alerts past amber, sooner over more sensitive livestock',
    },
    po4: { green: [0, 3], amber: [0, 6], why: 'fish food and dosing hold 0.5–3 ppm; more is overfeeding' },
    o2: {
      green: [OXYGEN_COMFORT, 12],
      amber: [OXYGEN_EDGE, 16],
      why: `warm water saturates near 8 mg/L and a planting lifts it half as high again by afternoon; fish struggle under ${OXYGEN_EDGE}`,
    },
    co2: {
      green: [0.4, lines.co2],
      amber: [0.1, lines.co2],
      why: 'a room’s air alone holds 1.2 and what breathes a little more; a planting draws it down by afternoon, and under a third of that has stripped the water; injected tanks aim 20–30, and over green it harms the most sensitive animal',
    },
    ph: {
      green: [6, 8.2],
      amber: [5.5, 8.8],
      why: 'under a room’s air 5 dKH stands at 8.1 and 10 dKH at 8.4, and plants lift it a few tenths by afternoon; soft-water fish are past their range above about 8, and every fish here past 8.5',
    },
    kh: { green: [1, 12], amber: [0.3, 18], why: 'soft soil tanks sit near 1, hard tap near 12; a crash to 0 lets pH fall' },
    gh: { green: [2, 18], amber: [1, 25], why: 'community fish are kept from ~3 to 15; soft-water species go lower, livebearers higher' },
    level: {
      green: [levelLine + (100 - levelLine) * LEVEL_WATCHED, ANY],
      amber: [levelLine, ANY],
      why: 'a tank is topped off long before its animals take harm, where the engine alerts',
    },
    waste: {
      green: [0, grams(10)],
      amber: [0, grams(50)],
      why: 'droppings and shed tissue rot within days; tens of mg/L standing in the water is a tank left to foul',
    },
    bodies: { green: [0, BODY_LINE], amber: [0, BODY_LINE], why: 'a body is taken out the day it is found; the engine alerts to one' },
    mulm: {
      green: [0, grams(100)],
      amber: [0, grams(500)],
      why: 'a vacuumed bed holds tens of mg of mulm per litre of tank; hundreds is an overfed tank or a bed nobody vacuums',
    },
    cover: { green: [0.3, 1.2], amber: [0.1, 2], why: 'a planted floor is full, not stacked; a keeper thins past it' },
    shade: { green: [0, 0.8], amber: [0, 0.95], why: 'past this the understory is in the dark' },
    floor_par: { green: [8, ANY], amber: [2, ANY], why: 'the hardiest plant on the roster lives from 8 PAR; under 2 the floor is dark' },
    plant_cond: { green: [60, ANY], amber: [30, ANY], why: 'healthy plants look healthy; under 30 they are melting' },
    fish_health: { green: [70, ANY], amber: [40, ANY], why: 'fish in a maintained tank look healthy' },
    fish_reserve: {
      green: [40, ANY],
      amber: [15, ANY],
      why: 'a fed fish carries reserve; it drains weeks before health shows a fish going short',
    },
    ...colonyConditions,
    green_water: {
      green: [0, BLOOM_COVERAGE_LINE],
      amber: [0, 2 * BLOOM_COVERAGE_LINE],
      alarm: BLOOM_COVERAGE_LINE,
      why: 'a trace in the water is normal; the water going green is not',
    },
    film: {
      green: [0, BLOOM_COVERAGE_LINE],
      amber: [0, 2 * BLOOM_COVERAGE_LINE],
      alarm: BLOOM_COVERAGE_LINE,
      why: 'a kept tank shows some film on its glass; a coated one is not kept',
    },
  };
}

const COMFORT = { temp: 'temperatureRange', ph: 'phRange', gh: 'ghRange' } as const satisfies Partial<Record<ReadingId, string>>;

/** The readings each species has a range of its own for. */
export type ComfortReading = keyof typeof COMFORT;

const COMFORT_READINGS = Object.keys(COMFORT) as ComfortReading[];

/** One end of a range several species share, and every species it is the end of. */
export interface ComfortEnd {
  at: number;
  who: readonly AnimalSpecies[];
}

/** The range every animal in a tank can stand, in the reading's own unit; null where none lives. Its low is over its high where no water suits them all. */
export function comfortRange(reading: ComfortReading, { fish, colonies }: Pick<Household, 'fish' | 'colonies'>): { low: ComfortEnd; high: ComfortEnd } | null {
  const species = [...new Set([...fish, ...colonies].map((animal): AnimalSpecies => animal.species))];
  if (species.length === 0) return null;
  const rangeOf = (one: AnimalSpecies): Range => (isColonySpecies(one) ? COLONY_SPECIES_DATA[one] : FISH_SPECIES_DATA[one])[COMFORT[reading]];
  const tightest = (end: 0 | 1, narrowest: (...ends: number[]) => number): ComfortEnd => {
    const at = narrowest(...species.map((one) => rangeOf(one)[end]));
    return { at, who: species.filter((one) => rangeOf(one)[end] === at) };
  };
  return { low: tightest(0, Math.max), high: tightest(1, Math.min) };
}

/** One end of a reading's band: worth watching past `watch`, past `alert` in trouble. `who` it is the range of, where it is a species' own: all of them that share it. */
export interface Edge {
  watch: number;
  alert: number;
  who?: readonly AnimalSpecies[];
}

export type Side = 'low' | 'high';
export type Edges<Id extends string = ReadingId> = Partial<Record<Id, { [S in Side]?: Edge }>>;

const CONDITIONS = ['fish_health', 'plant_cond', ...COLONY_SPECIES.map((species) => `${species}_condition` as const)] as const satisfies readonly ReadingId[];

/** Banded for the floor a keeper means to plant and light, which nothing in a tank says: whoever goes short of light there shows it in its condition. */
const UNJUDGED = ['cover', 'shade', 'floor_par'] as const satisfies readonly ReadingId[];

/** What harms animals and feeds plants, or that plants make for themselves: a cycle run without fish is no alarm. */
const ANIMALS_MIND = [
  ['tan', 'high'],
  ['nh3', 'high'],
  ['no2', 'high'],
  ['co2', 'high'],
  ['o2', 'low'],
] as const satisfies readonly (readonly [ReadingId, Side])[];

const edgesIn = ({ green, amber, alarm }: Band): { [S in Side]?: Edge } => ({
  ...(green[0] > 0 && { low: { watch: green[0], alert: amber[0] } }),
  ...(Number.isFinite(green[1]) && { high: { watch: green[1], alert: alarm ?? amber[1] } }),
});

/**
 * Where each reading of a tank leaves its band, for who lives in it: the bands
 * of any tank, held to the range its own animals share, and to the engine's
 * lines. An empty tank has nobody to be out of a band for, and is judged by its
 * waterline alone.
 */
export function edgesFor(household: Household, config: TunableConfig): Edges {
  const bands = bandsFor(household, config);
  const hasAnimals = household.fish.length + household.colonies.length > 0;
  if (!hasAnimals && household.plants.length === 0) return { level: edgesIn(bands.level!) };

  const edges: Edges = Object.fromEntries(Object.entries(bands).map(([id, band]) => [id, edgesIn(band)]));
  for (const id of UNJUDGED) delete edges[id];
  for (const id of CONDITIONS) edges[id] = { low: { watch: HEALTHY_CONDITION, alert: bands[id]!.amber[0] } };
  for (const id of COMFORT_READINGS) {
    const shared = comfortRange(id, household);
    if (shared === null) delete edges[id];
    else {
      const { low, high } = shared;
      const [lowest, highest] = bands[id]!.amber;
      edges[id] = {
        low: { watch: low.at, alert: Math.min(low.at, lowest), who: low.who },
        high: { watch: high.at, alert: Math.max(high.at, highest), who: high.who },
      };
    }
  }
  if (!hasAnimals) for (const [id, side] of ANIMALS_MIND) delete edges[id]?.[side];
  return edges;
}
