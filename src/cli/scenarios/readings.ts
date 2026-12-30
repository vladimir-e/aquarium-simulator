import type { Colony, SimulationState } from '../../simulation/state.js';
import type { TunableConfig } from '../../simulation/config/index.js';
import { floorCover, floorLight, floorShade, sizeOf } from '../../simulation/plants/canopy.js';
import { freeAmmoniaPpm } from '../../simulation/systems/nitrogen-cycle.js';
import { CO2_EDGE } from '../../simulation/livestock/tolerance.js';
import type { ToxinVector } from '../../simulation/config/livestock.js';
import { fishMass, fishParams } from '../../simulation/systems/fish-body.js';
import { wellFed } from '../../simulation/systems/reserve.js';
import { BLOOM_COVERAGE_LINE } from '../../simulation/alerts/bloom.js';
import { guildPopulation } from '../../simulation/resources/index.js';
import { getDgh, getDkh, getPpm } from '../../simulation/resources/helpers.js';
import { getPh } from '../../simulation/core/carbonate.js';
import { MG_PER_G } from '../../simulation/core/chemistry.js';
import { ALGAE, ALGAE_KINDS, bloomCoverage, type AlgaeKind } from '../../simulation/algae/index.js';
import { COLONY_SPECIES, COLONY_SPECIES_DATA, type ColonySpecies } from '../../simulation/livestock/colonies/species.js';
import { colonyMass } from '../../simulation/livestock/colonies/body.js';
import { toFahrenheit } from '../units.js';
import { snakeCase, type SnakeCase } from '../names.js';

export interface Band {
  green: readonly [number, number];
  amber: readonly [number, number];
  why: string;
}

export type Grade = 'G' | 'A' | 'R';

export interface Reading<Id extends string = string> {
  id: Id;
  label: string;
  unit: string;
  digits: number;
  read: (state: SimulationState, config: TunableConfig) => number | null;
  /** Left out where no size is right or wrong: the value prints ungraded. A toxin's is read off the tank's `alertLines`. */
  band?: Band | ((lines: ToxinVector) => Band);
  /** Unbanded on an uncycled start until the cycle has had its month. */
  cycle?: boolean;
  /** Banded as a share of the tank's starting value. */
  ofStart?: boolean;
  /** Left out of the table where the run never has it. */
  sparse?: boolean;
  /** Reads 0 where the tank started with some and has none left. */
  extinct?: boolean;
}

const mean = (values: number[]): number | null =>
  values.length === 0 ? null : values.reduce((sum, v) => sum + v, 0) / values.length;

const ANY = Infinity;

const BLOOM_WHY: Record<AlgaeKind, string> = {
  greenWater: 'a trace in the water is normal; the water going green is not',
  film: 'a kept tank shows some film on its glass; a coated one is not kept',
};

const DEFINITIONS = [
  {
    id: 'temp',
    label: 'temp',
    unit: '°F',
    digits: 1,
    read: (s): number => toFahrenheit(s.resources.temperature),
    band: { green: [74, 82], amber: [70, 86], why: 'tropical community fish live at 74–82 °F' },
  },
  {
    id: 'nh3',
    label: 'NH₃ free',
    unit: 'ppm',
    digits: 3,
    read: (s): number => freeAmmoniaPpm(s.resources),
    band: ({ ammonia }): Band => ({
      green: [0, ammonia],
      amber: [0, 7.5 * ammonia],
      why: 'the engine alerts past green, sooner over more sensitive livestock; several times past it animals lose health faster than they earn it',
    }),
    cycle: true,
  },
  {
    id: 'tan',
    label: 'NH₃+NH₄ total',
    unit: 'ppm',
    digits: 2,
    read: (s): number => getPpm(s.resources.ammonia, s.resources.water),
    band: { green: [0, 0.25], amber: [0, 1], why: 'a cycled tank tests 0 on a hobby kit; 0.25 is the first colour step' },
    cycle: true,
  },
  {
    id: 'no2',
    label: 'NO₂',
    unit: 'ppm',
    digits: 2,
    read: (s): number => getPpm(s.resources.nitrite, s.resources.water),
    band: ({ nitrite }): Band => ({
      green: [0, nitrite / 2],
      amber: [0, nitrite],
      why: 'a cycled tank tests 0; the engine alerts past amber, sooner over more sensitive livestock',
    }),
    cycle: true,
  },
  {
    id: 'aob',
    label: 'AOB',
    unit: 'units',
    digits: 0,
    read: (s): number => guildPopulation(s.resources, 'aob'),
  },
  {
    id: 'media_aob',
    label: 'AOB on media',
    unit: 'units',
    digits: 0,
    read: (s): number => s.resources.mediaAob,
  },
  {
    id: 'nob',
    label: 'NOB',
    unit: 'units',
    digits: 0,
    read: (s): number => guildPopulation(s.resources, 'nob'),
  },
  {
    id: 'media_nob',
    label: 'NOB on media',
    unit: 'units',
    digits: 0,
    read: (s): number => s.resources.mediaNob,
  },
  {
    id: 'no3',
    label: 'NO₃',
    unit: 'ppm',
    digits: 1,
    read: (s): number => getPpm(s.resources.nitrate, s.resources.water),
    band: { green: [0, 40], amber: [0, 80], why: 'weekly changes keep a stocked tank under ~40 ppm' },
  },
  {
    id: 'po4',
    label: 'PO₄',
    unit: 'ppm',
    digits: 2,
    read: (s): number => getPpm(s.resources.phosphate, s.resources.water),
    band: { green: [0, 3], amber: [0, 6], why: 'fish food and dosing hold 0.5–3 ppm; more is overfeeding' },
  },
  {
    id: 'o2',
    label: 'O₂',
    unit: 'mg/L',
    digits: 1,
    read: (s): number => s.resources.oxygen,
    band: { green: [6, 12], amber: [4, 16], why: 'warm water saturates near 8 mg/L and a planting lifts it half as high again by afternoon; fish struggle under 4' },
  },
  {
    id: 'co2',
    label: 'CO₂',
    unit: 'mg/L',
    digits: 1,
    read: (s): number => s.resources.co2,
    band: {
      green: [0.4, CO2_EDGE],
      amber: [0.1, CO2_EDGE],
      why: `a room's air alone holds 1.2 and what breathes a little more; a planting draws it down by afternoon, and under a third of that has stripped the water; injected tanks aim 20–30, and past ${CO2_EDGE} it harms fish`,
    },
  },
  {
    id: 'ph',
    label: 'pH',
    unit: '',
    digits: 2,
    read: (s): number => getPh(s.resources),
    band: { green: [6, 8.2], amber: [5.5, 8.8], why: 'under a room’s air 5 dKH stands at 8.1 and 10 dKH at 8.4, and plants lift it a few tenths by afternoon; soft-water fish are past their range above about 8, and every fish here past 8.5' },
  },
  {
    id: 'kh',
    label: 'KH',
    unit: 'dKH',
    digits: 1,
    read: (s): number => getDkh(s.resources.kh, s.resources.water),
    band: { green: [1, 12], amber: [0.3, 18], why: 'soft soil tanks sit near 1, hard tap near 12; a crash to 0 lets pH fall' },
  },
  {
    id: 'gh',
    label: 'GH',
    unit: 'dGH',
    digits: 1,
    read: (s): number => getDgh(s.resources.gh, s.resources.water),
    band: { green: [2, 18], amber: [1, 25], why: 'community fish are kept from ~3 to 15; soft-water species go lower, livebearers higher' },
  },
  {
    id: 'waste',
    label: 'waste',
    unit: 'mg/L',
    digits: 2,
    read: (s): number => getPpm(s.resources.waste.grams * MG_PER_G, s.resources.water),
    band: {
      green: [0, 10],
      amber: [0, 50],
      why: 'droppings and shed tissue rot within days; tens of mg/L standing in the water is a tank left to foul',
    },
  },
  {
    id: 'mulm',
    label: 'mulm',
    unit: 'mg/L',
    digits: 1,
    read: (s): number | null =>
      s.equipment.substrate.type === 'none'
        ? null
        : getPpm(s.equipment.substrate.organicReserve.grams * MG_PER_G, s.tank.capacity),
    band: {
      green: [0, 100],
      amber: [0, 500],
      why: 'a vacuumed bed holds tens of mg of mulm per litre of tank; hundreds is an overfed tank or a bed nobody vacuums',
    },
  },
  {
    id: 'plants',
    label: 'plants',
    unit: '#',
    digits: 0,
    read: (s): number => s.plants.length,
    band: { green: [0.9, ANY], amber: [0.5, ANY], why: 'a maintained tank loses the odd stem, not half its plants' },
    ofStart: true,
  },
  {
    id: 'plant_size',
    label: 'plant size Σ',
    unit: '%',
    digits: 0,
    read: (s): number => s.plants.reduce((sum, p) => sum + sizeOf(p), 0),
    band: { green: [0.8, ANY], amber: [0.4, ANY], why: 'plants hold or grow under care; melting back by half is a problem' },
    ofStart: true,
  },
  {
    id: 'cover',
    label: 'floor cover',
    unit: '×',
    digits: 2,
    read: (s): number | null => (s.plants.length === 0 ? null : floorCover(s.plants, s.tank.capacity)),
    band: { green: [0.3, 1.2], amber: [0.1, 2], why: 'a planted floor is full, not stacked; a keeper thins past it' },
  },
  {
    id: 'shade',
    label: 'floor shade',
    unit: '',
    digits: 2,
    read: (s, config): number | null =>
      s.plants.length === 0 ? null : floorShade(s.plants, s.tank.capacity, config.optics),
    band: { green: [0, 0.8], amber: [0, 0.95], why: 'past this the understory is in the dark' },
  },
  {
    id: 'floor_par',
    label: 'floor PAR',
    unit: 'PAR',
    digits: 0,
    read: (s, config): number => floorLight(s, config.optics),
    band: {
      green: [8, ANY],
      amber: [2, ANY],
      why: 'the hardiest plant on the roster lives from 8 PAR; under 2 the floor is dark',
    },
  },
  {
    id: 'plant_cond',
    label: 'plant cond',
    unit: '%',
    digits: 0,
    read: (s): number | null => mean(s.plants.map((p) => p.condition)),
    band: { green: [60, 100], amber: [30, 100], why: 'healthy plants look healthy; under 30 they are melting' },
  },
  {
    id: 'fish',
    label: 'fish',
    unit: '#',
    digits: 0,
    read: (s): number => s.fish.length,
    band: { green: [0.9, ANY], amber: [0.7, ANY], why: 'the odd loss in months is normal; a third gone is not' },
    ofStart: true,
  },
  {
    id: 'fish_health',
    label: 'fish health',
    unit: '%',
    digits: 0,
    read: (s): number | null => mean(s.fish.map((f) => f.health)),
    band: { green: [70, 100], amber: [40, 100], why: 'fish in a maintained tank look healthy' },
  },
  {
    id: 'fish_mass',
    label: 'fish mass mean',
    unit: 'g',
    digits: 2,
    read: (s): number | null => mean(s.fish.map(fishMass)),
  },
  {
    id: 'fish_reserve',
    label: 'fish reserve',
    unit: '%',
    digits: 0,
    read: (s): number | null => mean(s.fish.map((f) => 100 * wellFed(f.budget, fishParams(f)))),
    band: { green: [40, 100], amber: [15, 100], why: 'a fed fish carries reserve; it drains weeks before health shows a fish going short' },
  },
  ...COLONY_SPECIES.flatMap((species): Reading<`${ColonySpecies}_mass` | `${ColonySpecies}_condition`>[] => {
    const name = COLONY_SPECIES_DATA[species].name.toLowerCase();
    const colony = (s: SimulationState): Colony | undefined => s.colonies.find((c) => c.species === species);
    return [
      {
        id: `${species}_mass`,
        label: `${name} mass`,
        unit: 'g',
        digits: 2,
        read: (s): number | null => {
          const held = colony(s);
          return held === undefined ? null : colonyMass(held);
        },
        sparse: true,
        extinct: true,
      },
      {
        id: `${species}_condition`,
        label: `${name} cond`,
        unit: '%',
        digits: 0,
        read: (s): number | null => colony(s)?.condition ?? null,
        band: { green: [70, 100], amber: [40, 100], why: 'a colony under 100 thins, faster the lower it stands' },
        sparse: true,
      },
    ];
  }),
  ...ALGAE_KINDS.map(
    (kind): Reading<SnakeCase<AlgaeKind>> => ({
      id: snakeCase(kind),
      label: ALGAE[kind].name.toLowerCase(),
      unit: '/100',
      digits: 0,
      read: (s) => bloomCoverage(s, kind),
      band: { green: [0, BLOOM_COVERAGE_LINE], amber: [0, 2 * BLOOM_COVERAGE_LINE], why: BLOOM_WHY[kind] },
    })
  ),
] as const satisfies readonly Reading[];

export type ReadingId = (typeof DEFINITIONS)[number]['id'];

export const READINGS: readonly Reading<ReadingId>[] = DEFINITIONS;

export type BandOverrides = Partial<Record<ReadingId, Band>>;

const UNCYCLED_GRACE_DAYS = 30;

const within = (value: number, [lo, hi]: readonly [number, number]): boolean =>
  value >= lo && value <= hi;

export function classify(value: number, band: Band): Grade {
  if (within(value, band.green)) return 'G';
  if (within(value, band.amber)) return 'A';
  return 'R';
}

export function bandOf({ band }: Pick<Reading, 'band'>, lines: ToxinVector): Band | undefined {
  return typeof band === 'function' ? band(lines) : band;
}

interface GradeContext {
  day: number;
  cycled: boolean;
  start: number | null;
  /** The tank's `alertLines`. */
  lines: ToxinVector;
  overrides?: BandOverrides;
}

export function gradeReading(
  reading: Reading<ReadingId>,
  value: number | null,
  { day, cycled, start, lines, overrides }: GradeContext
): Grade | null {
  if (value === null) return null;
  if (reading.cycle && !cycled && day < UNCYCLED_GRACE_DAYS) return null;
  const band = overrides?.[reading.id] ?? bandOf(reading, lines);
  if (band === undefined) return null;
  if (!reading.ofStart) return classify(value, band);
  return start === null || start <= 0 ? null : classify(value / start, band);
}
