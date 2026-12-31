/**
 * What an action will do to the tank, taken from the engine rather than
 * predicted. Every row is one reading read off the state before and the state
 * `applyAction` returns, so a preview and its commit cannot disagree. The whole
 * list is checked each time and only the readings that moved are shown, so a
 * verb can never quietly under-report a consequence it happens not to expect.
 *
 * Each row carries the strip the reading is read on everywhere else — same
 * scale, same band — with the standing value as a ghost marker and the value
 * the commit would leave as the live one.
 */

import {
  ALGAE,
  ALGAE_KINDS,
  plantLightTaken,
  sizeOf,
  type FishSpeciesData,
  type SimulationState,
} from '../../simulation/index.js';
import {
  ammoniaAlertLine,
  BLOOM_COVERAGE_LINE,
  waterLevelAlertLine,
} from '../../simulation/alerts/index.js';
import {
  alertLines,
  OXYGEN_EDGE,
} from '../../simulation/livestock/tolerance.js';
import { BLOOM_READING, READINGS } from '../../readings/index.js';
import type { Nutrient, TunableConfig } from '../../simulation/config/index.js';
import type { ToxinVector } from '../../simulation/config/livestock.js';
import {
  Co2Resource,
  FoodResource,
  IronResource,
  OxygenResource,
  PhosphateResource,
  PotassiumResource,
  WasteResource,
} from '../../simulation/resources/index.js';
import type { StripBand } from '../components/ui/strip.js';
import { DISPLAY_CEILING, onScale } from '../readings';
import {
  algaeReading,
  bedReading,
  classifyVital,
  figure,
  nutrientReadings,
  plantingStores,
  readingAt,
  stockedBand,
  trackAt,
  toleranceStatus,
  waterReadings,
  TAB_DECIMALS,
  WATER_DECIMALS,
  type BedReading,
  type NutrientReading,
  type Status,
  type WaterKey,
  type WaterReading,
} from '../run';
import {
  COVERAGE_DECIMALS,
  formatTemperature,
  getTemperatureUnit,
  toDisplayTemperature,
  type UnitSystem,
} from '../utils/units.js';

export interface PreviewRow {
  key: string;
  label: string;
  before: string;
  after: string;
  unit: string;
  status: Status;
  /** Where the standing value sits on the track, 0–1; null where there is none. */
  from: number | null;
  /** Where the commit would leave it. */
  to: number | null;
  band: StripBand | null;
  /** The engine fact that qualifies the new value, when there is one. */
  note: string | null;
}

/**
 * One state, read the way every other surface reads it. The water sheet and the
 * nutrient sheet are taken once per state because a row needs its neighbours'
 * arithmetic — nitrate's line can be the least hardy plant's edge.
 */
interface Sheet {
  state: SimulationState;
  config: TunableConfig;
  units: UnitSystem;
  water: Record<WaterKey, WaterReading>;
  nutrients: Record<Nutrient, NutrientReading>;
  bed: BedReading;
  /** ppm each toxin alerts at. */
  lines: ToxinVector;
}

function sheetOf(
  state: SimulationState,
  config: TunableConfig,
  units: UnitSystem,
  bedOn?: Nutrient | null
): Sheet {
  const stores = plantingStores(state, config);
  const nutrients = {} as Record<Nutrient, NutrientReading>;
  for (const reading of nutrientReadings(state, config, stores)) nutrients[reading.key] = reading;

  const water = {} as Record<WaterKey, WaterReading>;
  for (const reading of waterReadings(state, config, units, nutrients.nitrate)) {
    water[reading.key] = reading;
  }

  return { state, config, units, water, nutrients, bed: bedReading(state, config, stores, bedOn), lines: alertLines(state) };
}

function temperatureNote(value: number, _before: number | null, { state, units }: Sheet): string | null {
  const band = stockedBand(state, (data) => data.temperatureRange);
  if (band === null) return null;
  const { heater } = state.equipment;
  if (value < band.min) {
    const edge = `below ${formatTemperature(band.min, units, 0)}`;
    if (!heater.enabled) return `${edge} — no heater`;
    return heater.targetTemperature >= band.min
      ? `${edge} — heater recovers`
      : `${edge} — heater holds ${formatTemperature(heater.targetTemperature, units, 0)}`;
  }
  if (value > band.max) return `above ${formatTemperature(band.max, units, 0)} — no chiller`;
  return null;
}

type SpeciesRange = (data: FishSpeciesData) => [number, number];

function speciesEdgeNote(value: number, { state }: Sheet, range: SpeciesRange): string | null {
  const band = stockedBand(state, range);
  if (band === null) return null;
  if (value < band.min) return `below ${band.min.toFixed(1)} — ${band.minSpecies}`;
  if (value > band.max) return `above ${band.max.toFixed(1)} — ${band.maxSpecies}`;
  return null;
}

/** "still above" once the reading was already over the line the tank stood on before the action. */
function overLine(
  value: number,
  before: number | null,
  decimals: number,
  limit: number,
  limitBefore = limit
): string | null {
  if (value <= limit) return null;
  return `${before !== null && before > limitBefore ? 'still ' : ''}above ${limit.toFixed(decimals)}`;
}

/** How one reading prints, grades and stands on its strip. The last three are asked only of a value there is. */
interface PreviewSpec {
  key: string;
  label: string;
  /** Canonical value, in the engine's own units; null where the tank has nothing to read it off. */
  read: (sheet: Sheet) => number | null;
  unit: (units: UnitSystem) => string;
  display: (value: number, units: UnitSystem) => number;
  decimals: number;
  status: (value: number, sheet: Sheet) => Status;
  /** Position on the same display scale the reading book puts it on. */
  at: (value: number, sheet: Sheet) => number;
  band: (sheet: Sheet) => StripBand | null;
  note: (value: number, before: number | null, sheet: Sheet, standing: Sheet) => string | null;
}

const PPM = (): string => 'ppm';
const PERCENT = (): string => '%';
const same = (value: number): number => value;
const quiet = (): Status => 'neutral';
/** No band to be outside of, or nothing to qualify the new value with. */
const none = (): null => null;

/** A reading the water sheet already read, band, precision and all. */
function fromWater(
  key: WaterKey,
  rest: Pick<PreviewSpec, 'label' | 'unit' | 'display' | 'note'> &
    Partial<Pick<PreviewSpec, 'status' | 'band'>>
): PreviewSpec {
  return {
    key,
    decimals: WATER_DECIMALS[key],
    read: (sheet): number | null => sheet.water[key].value,
    status: (_value, sheet): Status => sheet.water[key].status,
    at: (value, sheet): number => trackAt(sheet.water[key].scale, value),
    band: (sheet): StripBand | null => sheet.water[key].band,
    ...rest,
  };
}

/** A tolerance reading: the band is the span every stocked species accepts. */
function tolerated(
  key: Extract<WaterKey, 'temperature' | 'ph' | 'gh'>,
  range: SpeciesRange
): Pick<PreviewSpec, 'status' | 'band'> {
  return {
    status: (value, { state }): Status => toleranceStatus(value, stockedBand(state, range)),
    band: ({ state }): StripBand | null => {
      const band = stockedBand(state, range);
      return band && { from: readingAt(key, band.min), to: readingAt(key, band.max) };
    },
  };
}

/** A plant food with no line of its own: an unlit track, quiet. */
function nutrient(key: Exclude<Nutrient, 'nitrate'>, label: string, decimals: number): PreviewSpec {
  return {
    key,
    label,
    read: (sheet): number | null => sheet.nutrients[key].ppm,
    unit: PPM,
    display: same,
    decimals,
    status: quiet,
    at: (value) => onScale(DISPLAY_CEILING[key], value),
    band: none,
    note: none,
  };
}

/**
 * Canonical order: the nitrogen cycle, then the physical readings, then the
 * dissolved gases, then plant food and the bed, then the organic stocks,
 * then the planting's shade and its largest unit. A verb's rows come out in
 * this order however many of them move.
 */
const PREVIEW_ROWS: PreviewSpec[] = [
  fromWater('ammonia', {
    label: 'NH₃',
    unit: PPM,
    display: same,
    note: (value, before, { state }, standing) =>
      overLine(
        value,
        before,
        WATER_DECIMALS.ammonia,
        ammoniaAlertLine(state),
        ammoniaAlertLine(standing.state)
      ),
  }),
  fromWater('nitrite', {
    label: 'NO₂',
    unit: PPM,
    display: same,
    note: (value, before, { lines }) => overLine(value, before, WATER_DECIMALS.nitrite, lines.nitrite),
  }),
  fromWater('nitrate', {
    label: 'NO₃',
    unit: PPM,
    display: same,
    note: (value, before, { nutrients }, standing) =>
      overLine(value, before, WATER_DECIMALS.nitrate, nutrients.nitrate.ceiling!, standing.nutrients.nitrate.ceiling!),
  }),
  fromWater('temperature', {
    label: 'Temp',
    unit: getTemperatureUnit,
    display: toDisplayTemperature,
    ...tolerated('temperature', (data) => data.temperatureRange),
    note: temperatureNote,
  }),
  fromWater('ph', {
    label: 'pH',
    unit: () => '',
    display: same,
    ...tolerated('ph', (data) => data.phRange),
    note: (value, _before, sheet) => speciesEdgeNote(value, sheet, (data) => data.phRange),
  }),
  fromWater('kh', {
    label: 'KH',
    unit: () => 'dKH',
    display: same,
    note: none,
  }),
  fromWater('gh', {
    label: 'GH',
    unit: () => 'dGH',
    display: same,
    ...tolerated('gh', (data) => data.ghRange),
    note: (value, _before, sheet) => speciesEdgeNote(value, sheet, (data) => data.ghRange),
  }),
  fromWater('level', {
    label: 'Level',
    unit: PERCENT,
    display: same,
    note: (value, _before, { config }) => {
      const line = waterLevelAlertLine(config);
      return value < line ? `below ${line} %` : null;
    },
  }),
  {
    key: 'oxygen',
    label: 'O₂',
    read: ({ state }) => READINGS.o2.read(state),
    unit: () => OxygenResource.unit,
    display: same,
    decimals: WATER_DECIMALS.oxygen,
    status: (value, { lines }) => classifyVital('oxygen', value, lines),
    at: (value) => onScale(DISPLAY_CEILING.oxygen, value),
    band: () => ({ from: onScale(DISPLAY_CEILING.oxygen, OXYGEN_EDGE), to: 1 }),
    note: (value) =>
      value < OXYGEN_EDGE ? `below ${OXYGEN_EDGE.toFixed(WATER_DECIMALS.oxygen)}` : null,
  },
  {
    key: 'co2',
    label: 'CO₂',
    read: ({ state }) => READINGS.co2.read(state),
    unit: () => Co2Resource.unit,
    display: same,
    decimals: WATER_DECIMALS.co2,
    status: (value, { lines }) => classifyVital('co2', value, lines),
    at: (value) => onScale(DISPLAY_CEILING.co2, value),
    band: ({ lines }) => ({ from: 0, to: onScale(DISPLAY_CEILING.co2, lines.co2) }),
    note: (value, before, { lines }) => overLine(value, before, WATER_DECIMALS.co2, lines.co2),
  },
  nutrient('phosphate', 'PO₄', PhosphateResource.precision),
  nutrient('potassium', 'K', PotassiumResource.precision),
  nutrient('iron', 'Fe', IronResource.precision),
  {
    key: 'bed',
    label: 'Bed',
    read: ({ bed }) => bed.tabs,
    unit: () => 'tabs',
    display: same,
    decimals: TAB_DECIMALS,
    status: quiet,
    at: (value, { bed }) => onScale(bed.scale, value),
    band: none,
    note: none,
  },
  {
    key: 'food',
    label: 'Food',
    read: ({ state }) => READINGS.food.read(state),
    unit: () => 'g',
    display: same,
    decimals: FoodResource.precision,
    status: quiet,
    at: (value) => onScale(DISPLAY_CEILING.food, value),
    band: none,
    note: none,
  },
  {
    key: 'waste',
    label: 'Waste',
    read: ({ state }) => READINGS.waste.read(state),
    unit: () => 'g',
    display: same,
    decimals: WasteResource.precision,
    status: quiet,
    at: (value) => onScale(DISPLAY_CEILING.waste, value),
    band: none,
    note: none,
  },
  {
    key: 'bodies',
    label: 'Bodies',
    read: ({ state }) => READINGS.bodies.read(state),
    unit: () => 'g',
    display: same,
    decimals: WasteResource.precision,
    status: quiet,
    at: (value) => onScale(DISPLAY_CEILING.waste, value),
    band: none,
    note: none,
  },
  ...ALGAE_KINDS.map(
    (kind): PreviewSpec => ({
      key: kind,
      label: ALGAE[kind].name,
      read: ({ state }) => READINGS[BLOOM_READING[kind]].read(state),
      unit: PERCENT,
      display: same,
      decimals: COVERAGE_DECIMALS,
      status: (value, { state, config }) =>
        algaeReading(kind, value, plantLightTaken(state, config.optics)[kind] * 100).status,
      at: (value) => onScale(DISPLAY_CEILING.algae, value),
      band: () => ({ from: 0, to: onScale(DISPLAY_CEILING.algae, BLOOM_COVERAGE_LINE) }),
      note: none,
    })
  ),
  {
    key: 'floorShade',
    label: 'Floor shade',
    read: ({ state, config }) => (READINGS.shade.read(state, config) ?? 0) * 100,
    unit: PERCENT,
    display: same,
    decimals: 1,
    status: quiet,
    at: (value) => value / 100,
    band: none,
    note: none,
  },
  {
    key: 'floorLight',
    label: 'Floor light',
    read: ({ state, config }) => READINGS.floor_par.read(state, config),
    unit: () => 'PAR',
    display: same,
    decimals: 0,
    status: quiet,
    at: (value, { state }) => onScale(state.equipment.light.par, value),
    band: none,
    note: none,
  },
  {
    key: 'largest',
    label: 'Largest',
    read: ({ state }) => state.plants.reduce((largest, plant) => Math.max(largest, sizeOf(plant)), 0),
    unit: PERCENT,
    display: Math.floor,
    decimals: 0,
    status: quiet,
    at: (value) => onScale(DISPLAY_CEILING.plantSize, value),
    band: none,
    note: none,
  },
];

export interface PreviewInput {
  before: SimulationState;
  /** The state the commit leaves. */
  after: SimulationState;
  config: TunableConfig;
  units: UnitSystem;
}

/** The rows for every reading the commit moves. */
export function previewRows({ before, after, config, units }: PreviewInput): PreviewRow[] {
  const standing = sheetOf(before, config, units);
  const sheet = sheetOf(after, config, units, standing.bed.nutrient);
  const rows: PreviewRow[] = [];

  for (const reading of PREVIEW_ROWS) {
    const format = (value: number | null): string =>
      figure(value === null ? null : reading.display(value, units), reading.decimals);
    const place = (value: number | null): number | null => (value === null ? null : reading.at(value, sheet));
    const from = reading.read(standing);
    const value = reading.read(sheet);
    if (format(value) === format(from)) continue;

    rows.push({
      key: reading.key,
      label: reading.label,
      before: format(from),
      after: format(value),
      unit: reading.unit(units),
      status: value === null ? 'neutral' : reading.status(value, sheet),
      from: place(from),
      to: place(value),
      band: reading.band(sheet),
      note: value === null ? null : reading.note(value, from, sheet, standing),
    });
  }

  return rows;
}
