import { ALGAE_KINDS, COLONY_SPECIES, type AlgaeKind, type ColonySpecies, type TunableConfig } from '../../simulation/index.js';
import { BLOOM_READING, READINGS, bandsFor, type Band, type Household, type Range, type ReadingId } from '../../readings/index.js';
import { toFahrenheit } from '../units.js';

export type Grade = 'G' | 'A' | 'R';

/** How the table prints and grades one of the history's readings. */
export interface TableReading<Id extends ReadingId = ReadingId> {
  id: Id;
  digits: number;
  /** The recorded value in the table's own unit, for a tank of so many litres, and that unit, where it prints another. */
  shown?: (value: number, litres: number) => number;
  unit?: string;
  /** Unbanded on an uncycled start until the cycle has had its month. */
  cycle?: boolean;
  /** Banded as a share of the run's starting value, and by this band, in place of its own value's. */
  share?: Band;
  /**
   * A running count of what died of another reading's stock: it prints what
   * died since the tank was opened, and its share is of that stock's starting
   * count, left once they are taken from it.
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

const DEFINITIONS = [
  { id: 'temp', unit: '°F', digits: 1, shown: toFahrenheit },
  { id: 'nh3', digits: 3, cycle: true },
  { id: 'tan', digits: 2, cycle: true },
  { id: 'no2', digits: 2, cycle: true },
  { id: 'aob', digits: 0 },
  { id: 'media_aob', digits: 0 },
  { id: 'nob', digits: 0 },
  { id: 'media_nob', digits: 0 },
  { id: 'no3', digits: 1 },
  { id: 'po4', digits: 2 },
  { id: 'o2', digits: 1 },
  { id: 'co2', digits: 1 },
  { id: 'ph', digits: 2 },
  { id: 'kh', digits: 1 },
  { id: 'gh', digits: 1 },
  { id: 'waste', unit: 'mg/L', digits: 2, shown: mgPerLitre },
  { id: 'mulm', unit: 'mg/L', digits: 1, shown: mgPerLitre },
  { id: 'plants', digits: 0 },
  {
    id: 'plants_died',
    digits: 0,
    diedOf: 'plants',
    share: { green: [0.9, ANY], amber: [0.5, ANY], why: 'a maintained tank loses the odd stem, not half its plants' },
  },
  {
    id: 'plant_size',
    digits: 0,
    share: { green: [0.8, ANY], amber: [0.4, ANY], why: 'plants hold or grow under care; melting back by half is a problem' },
  },
  { id: 'cover', digits: 2 },
  { id: 'shade', digits: 2 },
  { id: 'floor_par', digits: 0 },
  { id: 'plant_cond', digits: 0 },
  {
    id: 'fish',
    digits: 0,
    share: { green: [0.9, ANY], amber: [0.7, ANY], why: 'the odd loss in months is normal; a third gone is not' },
  },
  { id: 'fish_health', digits: 0 },
  { id: 'fish_mass', digits: 2 },
  { id: 'fish_reserve', digits: 0 },
  ...COLONY_SPECIES.flatMap((species): TableReading<`${ColonySpecies}_mass` | `${ColonySpecies}_condition`>[] => [
    { id: `${species}_mass`, digits: 2, sparse: true, extinct: true },
    { id: `${species}_condition`, digits: 0, sparse: true },
  ]),
  ...ALGAE_KINDS.map((kind): TableReading<(typeof BLOOM_READING)[AlgaeKind]> => ({ id: BLOOM_READING[kind], digits: 0 })),
] as const satisfies readonly TableReading[];

export type TableId = (typeof DEFINITIONS)[number]['id'];

/** The table's rows, in the order it prints them. */
export const TABLE: readonly TableReading<TableId>[] = DEFINITIONS;

export const round = (value: number, digits: number): number => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

export const labelOf = ({ id }: Pick<TableReading, 'id'>): string => READINGS[id].name;

export const unitOf = ({ id, unit }: Pick<TableReading, 'id' | 'unit'>): string => unit ?? READINGS[id].unit;

/** A tank's bands by reading. */
export type TableBands = Partial<Record<TableId, Band>>;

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

/** The table's band for each reading of a tank, in the unit it prints and to the digits. */
export function tableBands(household: Household, config: TunableConfig): TableBands {
  const bands = bandsFor(household, config);
  return Object.fromEntries(
    TABLE.flatMap(({ id, digits, shown, share }) => {
      const band = share ?? bands[id];
      if (band === undefined) return [];
      if (shown === undefined) return [[id, band]];
      const at = (end: number): number => round(shown(end, household.tank.capacity), digits);
      const printed = ([lo, hi]: Range): Range => [at(lo), at(hi)];
      return [[id, { ...band, green: printed(band.green), amber: printed(band.amber) }]];
    })
  );
}

/** What a reading's band is a share of, where it is one. */
export function shareOf({ share, diedOf }: Pick<TableReading, 'share' | 'diedOf'>): string | undefined {
  if (share === undefined) return undefined;
  return diedOf === undefined ? 'of the start' : `of the starting ${READINGS[diedOf].name} left after deaths`;
}

/** A value in the terms its band is in. */
export function banded(reading: Pick<TableReading, 'share' | 'diedOf'>, value: number, start: number | null): number | null {
  if (shareOf(reading) === undefined) return value;
  if (start === null || start <= 0) return null;
  return reading.diedOf === undefined ? value / start : 1 - value / start;
}

interface GradeContext {
  day: number;
  cycled: boolean;
  /** What the tank started with, of the reading or of the stock it counts the dead of. */
  start: number | null;
  /** The tank's `tableBands`. */
  bands: TableBands;
  overrides?: BandOverrides;
}

export function gradeReading(
  reading: TableReading<TableId>,
  value: number | null,
  { day, cycled, start, bands, overrides }: GradeContext
): Grade | null {
  if (value === null) return null;
  if (reading.cycle && !cycled && day < UNCYCLED_GRACE_DAYS) return null;
  const own = dayBands(overrides?.[reading.id]).find(({ until = Infinity }) => day <= until);
  const band = own ?? bands[reading.id];
  if (band === undefined) return null;
  const read = banded(reading, value, start);
  return read === null ? null : classify(read, band);
}
