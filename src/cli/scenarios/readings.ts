import { CO2_EDGE } from '../../simulation/livestock/tolerance.js';
import type { ToxinVector } from '../../simulation/config/livestock.js';
import { BLOOM_COVERAGE_LINE } from '../../simulation/alerts/bloom.js';
import { ALGAE_KINDS, type AlgaeKind } from '../../simulation/algae/index.js';
import { COLONY_SPECIES, type ColonySpecies } from '../../simulation/livestock/colonies/species.js';
import { BLOOM_READING, READINGS, type ReadingId } from '../../readings/index.js';
import { toFahrenheit } from '../units.js';

export type Range = readonly [number, number];

export interface Band {
  green: Range;
  amber: Range;
  why: string;
}

export type Grade = 'G' | 'A' | 'R';

/** How the table prints and grades one of the history's readings. */
export interface TableReading<Id extends ReadingId = ReadingId> {
  id: Id;
  digits: number;
  /** The recorded value in the table's own unit, for a tank of so many litres, and that unit, where it prints another. */
  shown?: (value: number, litres: number) => number;
  unit?: string;
  /** Left out where no size is right or wrong: the value prints ungraded. A toxin's is read off the tank's `alertLines`. */
  band?: Band | ((lines: ToxinVector) => Band);
  /** Unbanded on an uncycled start until the cycle has had its month. */
  cycle?: boolean;
  /** Banded as a share of the tank's starting value. */
  ofStart?: boolean;
  /**
   * A running count of what died of another reading's stock: it prints what
   * died since the tank was opened, and is banded as the share of that stock's
   * starting count left once they are taken from it.
   */
  diedOf?: ReadingId;
  /** Left out of the table where the run never has it. */
  sparse?: boolean;
  /** Reads 0 where the tank started with some and has none left. */
  extinct?: boolean;
}

const ANY = Infinity;

const MG_PER_G = 1000;

const mgPerLitre = (grams: number, litres: number): number => (grams * MG_PER_G) / litres;

const BLOOM_WHY: Record<AlgaeKind, string> = {
  greenWater: 'a trace in the water is normal; the water going green is not',
  film: 'a kept tank shows some film on its glass; a coated one is not kept',
};

const DEFINITIONS = [
  {
    id: 'temp',
    unit: '°F',
    digits: 1,
    shown: toFahrenheit,
    band: { green: [74, 82], amber: [70, 86], why: 'tropical community fish live at 74–82 °F' },
  },
  {
    id: 'nh3',
    digits: 3,
    band: ({ ammonia }): Band => ({
      green: [0, ammonia],
      amber: [0, 7.5 * ammonia],
      why: 'the engine alerts past green, sooner over more sensitive livestock; several times past it animals lose health faster than they earn it',
    }),
    cycle: true,
  },
  {
    id: 'tan',
    digits: 2,
    band: { green: [0, 0.25], amber: [0, 1], why: 'a cycled tank tests 0 on a hobby kit; 0.25 is the first colour step' },
    cycle: true,
  },
  {
    id: 'no2',
    digits: 2,
    band: ({ nitrite }): Band => ({
      green: [0, nitrite / 2],
      amber: [0, nitrite],
      why: 'a cycled tank tests 0; the engine alerts past amber, sooner over more sensitive livestock',
    }),
    cycle: true,
  },
  {
    id: 'aob',
    digits: 0,
  },
  {
    id: 'media_aob',
    digits: 0,
  },
  {
    id: 'nob',
    digits: 0,
  },
  {
    id: 'media_nob',
    digits: 0,
  },
  {
    id: 'no3',
    digits: 1,
    band: { green: [0, 40], amber: [0, 80], why: 'weekly changes keep a stocked tank under ~40 ppm' },
  },
  {
    id: 'po4',
    digits: 2,
    band: { green: [0, 3], amber: [0, 6], why: 'fish food and dosing hold 0.5–3 ppm; more is overfeeding' },
  },
  {
    id: 'o2',
    digits: 1,
    band: { green: [6, 12], amber: [4, 16], why: 'warm water saturates near 8 mg/L and a planting lifts it half as high again by afternoon; fish struggle under 4' },
  },
  {
    id: 'co2',
    digits: 1,
    band: {
      green: [0.4, CO2_EDGE],
      amber: [0.1, CO2_EDGE],
      why: `a room's air alone holds 1.2 and what breathes a little more; a planting draws it down by afternoon, and under a third of that has stripped the water; injected tanks aim 20–30, and past ${CO2_EDGE} it harms fish`,
    },
  },
  {
    id: 'ph',
    digits: 2,
    band: { green: [6, 8.2], amber: [5.5, 8.8], why: 'under a room’s air 5 dKH stands at 8.1 and 10 dKH at 8.4, and plants lift it a few tenths by afternoon; soft-water fish are past their range above about 8, and every fish here past 8.5' },
  },
  {
    id: 'kh',
    digits: 1,
    band: { green: [1, 12], amber: [0.3, 18], why: 'soft soil tanks sit near 1, hard tap near 12; a crash to 0 lets pH fall' },
  },
  {
    id: 'gh',
    digits: 1,
    band: { green: [2, 18], amber: [1, 25], why: 'community fish are kept from ~3 to 15; soft-water species go lower, livebearers higher' },
  },
  {
    id: 'waste',
    unit: 'mg/L',
    digits: 2,
    shown: mgPerLitre,
    band: {
      green: [0, 10],
      amber: [0, 50],
      why: 'droppings and shed tissue rot within days; tens of mg/L standing in the water is a tank left to foul',
    },
  },
  {
    id: 'mulm',
    unit: 'mg/L',
    digits: 1,
    shown: mgPerLitre,
    band: {
      green: [0, 100],
      amber: [0, 500],
      why: 'a vacuumed bed holds tens of mg of mulm per litre of tank; hundreds is an overfed tank or a bed nobody vacuums',
    },
  },
  {
    id: 'plants',
    digits: 0,
  },
  {
    id: 'plants_died',
    digits: 0,
    band: { green: [0.9, ANY], amber: [0.5, ANY], why: 'a maintained tank loses the odd stem, not half its plants' },
    diedOf: 'plants',
  },
  {
    id: 'plant_size',
    digits: 0,
    band: { green: [0.8, ANY], amber: [0.4, ANY], why: 'plants hold or grow under care; melting back by half is a problem' },
    ofStart: true,
  },
  {
    id: 'cover',
    digits: 2,
    band: { green: [0.3, 1.2], amber: [0.1, 2], why: 'a planted floor is full, not stacked; a keeper thins past it' },
  },
  {
    id: 'shade',
    digits: 2,
    band: { green: [0, 0.8], amber: [0, 0.95], why: 'past this the understory is in the dark' },
  },
  {
    id: 'floor_par',
    digits: 0,
    band: {
      green: [8, ANY],
      amber: [2, ANY],
      why: 'the hardiest plant on the roster lives from 8 PAR; under 2 the floor is dark',
    },
  },
  {
    id: 'plant_cond',
    digits: 0,
    band: { green: [60, 100], amber: [30, 100], why: 'healthy plants look healthy; under 30 they are melting' },
  },
  {
    id: 'fish',
    digits: 0,
    band: { green: [0.9, ANY], amber: [0.7, ANY], why: 'the odd loss in months is normal; a third gone is not' },
    ofStart: true,
  },
  {
    id: 'fish_health',
    digits: 0,
    band: { green: [70, 100], amber: [40, 100], why: 'fish in a maintained tank look healthy' },
  },
  {
    id: 'fish_mass',
    digits: 2,
  },
  {
    id: 'fish_reserve',
    digits: 0,
    band: { green: [40, 100], amber: [15, 100], why: 'a fed fish carries reserve; it drains weeks before health shows a fish going short' },
  },
  ...COLONY_SPECIES.flatMap((species): TableReading<`${ColonySpecies}_mass` | `${ColonySpecies}_condition`>[] => [
    { id: `${species}_mass`, digits: 2, sparse: true, extinct: true },
    {
      id: `${species}_condition`,
      digits: 0,
      band: { green: [70, 100], amber: [40, 100], why: 'a colony under 100 thins, faster the lower it stands' },
      sparse: true,
    },
  ]),
  ...ALGAE_KINDS.map(
    (kind): TableReading<(typeof BLOOM_READING)[AlgaeKind]> => ({
      id: BLOOM_READING[kind],
      digits: 0,
      band: { green: [0, BLOOM_COVERAGE_LINE], amber: [0, 2 * BLOOM_COVERAGE_LINE], why: BLOOM_WHY[kind] },
    })
  ),
] as const satisfies readonly TableReading[];

export type TableId = (typeof DEFINITIONS)[number]['id'];

/** The table's rows, in the order it prints them. */
export const TABLE: readonly TableReading<TableId>[] = DEFINITIONS;

export const labelOf = ({ id }: Pick<TableReading, 'id'>): string => READINGS[id].name;

export const unitOf = ({ id, unit }: Pick<TableReading, 'id' | 'unit'>): string => unit ?? READINGS[id].unit;

/** A band held through day `until` of the run, or to its end without one. */
export type DayBand = Band & { until?: number };

/** A tank's own bands in place of the table's. A list is read in order of its days; past the last of them the table's holds again. */
export type BandOverrides = Partial<Record<TableId, Band | readonly DayBand[]>>;

export const dayBands = (override: Band | readonly DayBand[] | undefined): readonly DayBand[] =>
  override === undefined ? [] : 'why' in override ? [override] : override;

const UNCYCLED_GRACE_DAYS = 30;

export const within = (value: number, [lo, hi]: Range): boolean =>
  value >= lo && value <= hi;

export function classify(value: number, band: Band): Grade {
  if (within(value, band.green)) return 'G';
  if (within(value, band.amber)) return 'A';
  return 'R';
}

export function bandOf({ band }: Pick<TableReading, 'band'>, lines: ToxinVector): Band | undefined {
  return typeof band === 'function' ? band(lines) : band;
}

/** What a reading's band is a share of, where it is one. */
export function shareOf({ ofStart, diedOf }: Pick<TableReading, 'ofStart' | 'diedOf'>): string | undefined {
  if (diedOf !== undefined) return `of the starting ${READINGS[diedOf].name} left after deaths`;
  return ofStart ? 'of the start' : undefined;
}

/** A value in the terms its band is in. */
export function banded(reading: Pick<TableReading, 'ofStart' | 'diedOf'>, value: number, start: number | null): number | null {
  if (shareOf(reading) === undefined) return value;
  if (start === null || start <= 0) return null;
  return reading.diedOf === undefined ? value / start : 1 - value / start;
}

interface GradeContext {
  day: number;
  cycled: boolean;
  /** What the tank started with, of the reading or of the stock it counts the dead of. */
  start: number | null;
  /** The tank's `alertLines`. */
  lines: ToxinVector;
  overrides?: BandOverrides;
}

export function gradeReading(
  reading: TableReading<TableId>,
  value: number | null,
  { day, cycled, start, lines, overrides }: GradeContext
): Grade | null {
  if (value === null) return null;
  if (reading.cycle && !cycled && day < UNCYCLED_GRACE_DAYS) return null;
  const own = dayBands(overrides?.[reading.id]).find(({ until = Infinity }) => day <= until);
  const band = own ?? bandOf(reading, lines);
  if (band === undefined) return null;
  const read = banded(reading, value, start);
  return read === null ? null : classify(read, band);
}
