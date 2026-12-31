/**
 * Every reading the instrument can show, in one shape: the number, the band the
 * engine judges it against, what that band means in words, and what fills and
 * drains the stock where the run layer knows. Widgets render rows out of this
 * and the drawer inspects one of them by id, so a reading cannot say one thing
 * on the Overview and another in its own inspector.
 */

import {
  ALGAE,
  ALGAE_KINDS,
  mapKinds,
  plantLightTaken,
  REMOVED_BY,
  type AlgaeHabitat,
  type AlgaeKind,
  type BloomRemoval,
  type SimulationState,
} from '../../simulation/index.js';
import { habitatPlaces, namePlaces } from '../../simulation/algae/index.js';
import {
  ammoniaAlertLine,
  BODY_LINE,
  BLOOM_COVERAGE_LINE,
  PLANT_LIGHT_LINE,
  waterLevelAlertLine,
} from '../../simulation/alerts/index.js';
import {
  alertLines,
  CO2_EDGE,
  OXYGEN_EDGE,
} from '../../simulation/livestock/tolerance.js';
import type { Nutrient, TunableConfig } from '../../simulation/config/index.js';
import type { StripBand, StripTone } from '../components/ui/strip.js';
import {
  equipmentRows,
  rackSchedules,
  type EquipmentRow,
  type RackSchedules,
} from '../build';
import {
  algaeReading,
  bacteriaReadout,
  bedReading,
  dailyLightReading,
  doseDeltas,
  doseToCover,
  formatDose,
  gasReadings,
  readingAt,
  groupBySpecies,
  groupFry,
  groupPlantsBySpecies,
  nutrientReadings,
  NUTRIENT_LABEL,
  plantingStores,
  plantRows,
  colonyRow,
  projectedDrift,
  readFish,
  sharePercent,
  readHourAhead,
  stockedBand,
  toleranceStatus,
  waterReadings,
  wasteReadout,
  type BacteriaReadout,
  type BedReading,
  type CycleProjection,
  type DoseAdvice,
  type FryBatch,
  type GasReading,
  type HourAhead,
  type PlantSpeciesGroup,
  type SpeciesGroup,
  type NutrientReading,
  type PopulationRosterRow,
  RECORDED,
  recorded,
  type Status,
  type StoresFigure,
  type StockedBand,
  type WasteReadout,
  type WaterReading,
  DAILY_LIGHT_DECIMALS,
  DAILY_LIGHT_UNIT,
  TAB_DECIMALS,
  WATER_DECIMALS,
  WATER_SCALE,
  dayTrend,
  printsAsZero,
} from '../run';
import type { History } from '../../keeper/index.js';
import { BLOOM_READING, READINGS, type ReadingId } from '../../readings/index.js';
import { nitritePeak } from './peak.js';
import { categorizeLog } from '../review/category.js';
import {
  COVERAGE_DECIMALS,
  formatTemperatureRange,
  toDisplayTemperature,
  type UnitSystem,
} from '../utils/units.js';

export type ReadingViewId =
  | 'waste'
  | 'bodies'
  | 'ammonia'
  | 'nitrite'
  | 'nitrate'
  | 'nitrateDemand'
  | 'temperature'
  | 'ph'
  | 'kh'
  | 'gh'
  | 'level'
  | 'oxygen'
  | 'co2'
  | 'phosphate'
  | 'potassium'
  | 'iron'
  | 'bed'
  | AlgaeKind
  | 'dailyLight';

/** One arm of a stock's balance: what it is, and how fast it moves. */
export interface ReadingFlow {
  label: string;
  rate: string;
}

export interface ReadingView {
  id: ReadingViewId;
  name: string;
  /** Formatted in the reader's units, at this reading's fixed precision. */
  value: string;
  unit: string;
  /** Position on the display scale, 0–1; null where a dry tank leaves nothing to place. */
  at: number | null;
  band: StripBand | null;
  tone: StripTone;
  /** Direction and rate per day; empty while it holds, null until there is a clean day to measure it over. */
  trend: string | null;
  /** What the band means, in the engine's words. */
  sentence: string;
  /** Fills minus drains, where the run layer can close the balance. */
  net: string | null;
  fills: ReadingFlow[];
  drains: ReadingFlow[];
  /** The reading's column in the history, in display units, where it has one. */
  series: Series | null;
}

/**
 * The four plant foods, read beside the plants' stores of them — which is why
 * NO₃ has two readings: the toxin the engine alerts on, and the plants'
 * nitrogen.
 */
type DemandId = Extract<ReadingViewId, 'nitrateDemand' | 'phosphate' | 'potassium' | 'iron'>;

/** What a pool holds for the plants: the four foods in the water, and the bed. */
type FoodId = DemandId | 'bed';

const DEMAND_ID: Record<Nutrient, DemandId> = {
  nitrate: 'nitrateDemand',
  phosphate: 'phosphate',
  potassium: 'potassium',
  iron: 'iron',
};

/** A reading with the plants' word on it beside it. */
export interface NeedView extends ReadingView {
  beside: string;
}

/** The feeders' lowest-running store, on a strip of its own: banded from its Droop edge, coral under it. */
export interface StoresGauge {
  /** % full, the way the strip's marker stands. */
  value: string;
  at: number;
  band: StripBand;
  tone: StripTone;
}

/** A pool's food beside its feeders' stores of it — none while nothing feeds there. */
export interface FoodView extends ReadingView {
  stores: StoresGauge | null;
}

export type ReadingsById = {
  [K in ReadingViewId]: K extends FoodId ? FoodView : K extends 'dailyLight' ? NeedView : ReadingView;
};

/** Who lives here, folded the way every roster reads them. */
export interface Roster {
  fish: SpeciesGroup[];
  fry: FryBatch | null;
  plants: PlantSpeciesGroup[];
  /** The colonies, a population row a species. */
  colonies: PopulationRosterRow[];
  /** The blooms, a population row per kind, as both rosters carry them. */
  algae: PopulationRosterRow[];
}

/** The rack, and the clock the scheduled devices keep. */
export interface Rack {
  devices: EquipmentRow[];
  schedules: RackSchedules;
}

/** The millilitre that moves the plant foods, and how many of them it takes. */
export interface Dosing {
  advice: DoseAdvice | null;
  /** What a single millilitre adds, one line. */
  perMl: string;
}

export interface ReadingBook {
  /** What the tank is running on, for the line beside a title. */
  caption: string;
  /** The hour the next tick runs, which every forward-looking reading shares. */
  ahead: HourAhead;
  byId: ReadingsById;
  demand: FoodView[];
  nutrients: NutrientReading[];
  /** The bed's store for root feeders. */
  bed: BedReading;
  bacteria: BacteriaReadout;
  waste: WasteReadout;
  /** Where nitrite is headed, projected only when asked for. */
  nitritePeak: () => CycleProjection | null;
  roster: Roster;
  rack: Rack;
  dose: Dosing;
}

export interface TankInput {
  state: SimulationState;
  config: TunableConfig;
  history: History;
  units: UnitSystem;
}

type Series = (history: History) => (number | null)[];

const READING_OF: Partial<Record<ReadingViewId, ReadingId>> = { ...RECORDED, nitrateDemand: RECORDED.nitrate };

/**
 * The buffer and the readings taken off it, in the units the reader is on — so
 * the trend, the chart and the number it sits under can never be in different
 * scales.
 */
interface Tape {
  history: History;
  /** The tick the keeper last acted on: the buffer before it is another tank's. */
  since: number;
  seriesOf: (id: ReadingViewId) => Series | null;
}

function tapeOf(state: SimulationState, history: History, units: UnitSystem): Tape {
  const acted = state.logs.filter((log) => categorizeLog(log) === 'user');
  return {
    history,
    since: acted.length > 0 ? acted[acted.length - 1].tick : -Infinity,
    seriesOf: (id): Series | null => {
      const reading = READING_OF[id];
      if (reading === undefined) return null;
      if (reading !== 'temp') return (run) => recorded(run, reading);
      return (run) => recorded(run, reading).map((celsius) => celsius === null ? null : toDisplayTemperature(celsius, units));
    },
  };
}

/** Fixed precision per reading — the one place a reading's decimals are set. */
export const DECIMALS: Record<ReadingViewId, number> = {
  waste: 3,
  bodies: 3,
  ammonia: WATER_DECIMALS.ammonia,
  nitrite: WATER_DECIMALS.nitrite,
  nitrate: WATER_DECIMALS.nitrate,
  nitrateDemand: WATER_DECIMALS.nitrate,
  temperature: WATER_DECIMALS.temperature,
  ph: WATER_DECIMALS.ph,
  kh: WATER_DECIMALS.kh,
  gh: WATER_DECIMALS.gh,
  level: WATER_DECIMALS.level,
  oxygen: WATER_DECIMALS.oxygen,
  co2: WATER_DECIMALS.co2,
  phosphate: 2,
  potassium: 1,
  iron: 2,
  bed: TAB_DECIMALS,
  ...mapKinds(() => COVERAGE_DECIMALS),
  dailyLight: DAILY_LIGHT_DECIMALS,
};

/**
 * Display scales for the readings the engine draws no line on — shared with the
 * action preview, so a marker cannot sit at one place on a widget row and
 * another on the row that predicts it. Fixed, because a scale taken off the
 * value it is showing pins the marker wherever the value goes, and the strip
 * then reads the same on an empty tank and a filthy one. Ammonia's scale
 * stretches with its line instead.
 */
export const DISPLAY_CEILING = {
  waste: 2,
  food: 2,
  oxygen: 12,
  co2: CO2_EDGE * 1.5,
  algae: 100,
  plantSize: 100,
  // The one nitrate track: the lab sheet and the preview read it at one scale.
  nitrate: WATER_SCALE.nitrate[1],
  phosphate: 4,
  potassium: 30,
  iron: 1,
  dailyLight: 4,
} as const;

/** Position of a value on a scale that starts at zero. */
export function onScale(ceiling: number, value: number): number {
  return ceiling > 0 ? clamp(value / ceiling) : 0;
}

/** A figure in a band's sentence, at the precision its reading is read to. */
function said(id: ReadingViewId, value: number): string {
  return value.toFixed(DECIMALS[id]);
}

export function toneOf(status: Status): StripTone {
  return status === 'warn' || status === 'alert' ? status : 'ink';
}

function clamp(value: number): number {
  return Math.max(0, Math.min(1, value));
}

/** Position and band on a scale that starts at zero. */
function scale(max: number): (value: number) => number {
  return (value) => onScale(max, value);
}

/** Where a value sits, nowhere for one there isn't. */
const placed = (value: number | null, at: (value: number) => number): number | null => (value === null ? null : at(value));

const DAY = 24;

/**
 * Change over the last day, measured off the history buffer rather than
 * modelled, and only over a whole one the keeper has not touched: a part-day
 * is a slice of the tank's daily swing, and an action is a step the tank did
 * not take.
 */
function measuredTrend(tape: Tape, id: ReadingViewId): string | null {
  const read = tape.seriesOf(id);
  if (!read) return '';
  const { ticks } = tape.history;
  const last = ticks.length - 1;
  const first = last - DAY;
  if (first < 0 || ticks[first] !== ticks[last] - DAY || ticks[first] < tape.since) return null;
  const values = read(tape.history);
  const [now, before] = [values[last], values[first]];
  return now === null || before === null ? null : dayTrend(now - before, DECIMALS[id]);
}

function toleranceSentence(
  band: StockedBand | null,
  span: string,
  nothingStocked: string
): string {
  if (band === null) return nothingStocked;
  return `${span} — the span every stocked species tolerates`;
}

interface WaterSource {
  reading: WaterReading;
  /** Overrides the reading's own band, which temp and pH deliberately lack. */
  band?: StripBand | null;
  tone?: StripTone;
  sentence: string;
  net?: string;
  fills?: ReadingFlow[];
  drains?: ReadingFlow[];
}

function fromWater(id: ReadingViewId, tape: Tape, source: WaterSource): ReadingView {
  const { reading } = source;
  return {
    id,
    name: reading.name,
    value: reading.text,
    unit: reading.unit,
    at: reading.fill,
    band: source.band === undefined ? reading.band : source.band,
    tone: source.tone ?? toneOf(reading.status),
    trend: measuredTrend(tape, id),
    sentence: source.sentence,
    net: source.net ?? null,
    fills: source.fills ?? [],
    drains: source.drains ?? [],
    series: tape.seriesOf(id),
  };
}

export type RateUnit = 'ppm' | 'g';

const RATE_DECIMALS: Record<RateUnit, number> = { ppm: 4, g: 3 };

function signedRate(value: number, unit: RateUnit): string {
  return `${value >= 0 ? '+' : '−'}${Math.abs(value).toFixed(RATE_DECIMALS[unit])} ${unit}/h`;
}

/** One arm of a balance, or `none` where it is moving less than it can print. */
export function ratePerHour(value: number, unit: RateUnit): string {
  return printsAsZero(value, RATE_DECIMALS[unit]) ? 'none' : signedRate(value, unit);
}

/** A stock's fills minus its drains, or `steady` where the two cancel. */
export function netPerHour(value: number, unit: RateUnit): string {
  return printsAsZero(value, RATE_DECIMALS[unit]) ? 'steady' : signedRate(value, unit);
}

/**
 * What a nutrient's ceiling is, in words: nitrate's is the engine's alert
 * `line` unless the least hardy plant's own edge comes first.
 */
function harmClause(id: ReadingViewId, ceiling: number | null, line: number): string {
  if (ceiling === null) return '';
  return ceiling < line
    ? `past ${said(id, ceiling)} the least hardy plant here takes harm, and the engine alerts over ${said(id, line)}`
    : `the engine alerts over ${said(id, ceiling)}`;
}

/** A pool's feeders' stores on their own strip, while anything feeds there. */
function storesGauge(asked: boolean, { fill, edge, status }: StoresFigure): StoresGauge | null {
  if (!asked) return null;
  return { value: String(sharePercent(fill)), at: fill, band: { from: edge, to: 1 }, tone: toneOf(status) };
}

/**
 * A store's Droop edge, % full, printed on the side of it the store is on, so a
 * store just past its edge never reads as sitting on it.
 */
function edgePercent(fill: number, edge: number): number {
  const percent = edge * 100;
  return fill < edge ? Math.ceil(percent) : Math.floor(percent);
}

/** What the plants' stores of a nutrient say, and what the water does for them. */
function storesSentence(reading: NutrientReading): string {
  if (!reading.asked) return 'Nothing here feeds on it, so nothing stores it';
  const { fill, edge } = reading.stores;
  const held = `The plants store it, the store running lowest ${sharePercent(fill)} % full; under ${edgePercent(fill, edge)} % a plant takes harm`;
  return reading.depleted
    ? `${held}, and the water holds none to refill them`
    : `${held}, and the water refills them faster the more it holds`;
}

/** A nutrient in the water, ink on its band — nitrate's alert line — beside the plants' stores of it. */
function nutrientView(id: DemandId, reading: NutrientReading, line: number, tape: Tape, fills: ReadingFlow[] = []): FoodView {
  const at = scale(DISPLAY_CEILING[reading.key]);
  const harm = harmClause(id, reading.ceiling, line);
  return {
    id,
    name: reading.label,
    value: reading.text,
    unit: 'ppm',
    at: placed(reading.ppm, at),
    band: reading.ceiling === null ? null : { from: 0, to: at(reading.ceiling) },
    tone: toneOf(reading.status),
    trend: measuredTrend(tape, id),
    stores: storesGauge(reading.asked, reading.stores),
    sentence: `${storesSentence(reading)}${harm && `; ${harm}`}.`,
    net: null,
    fills,
    drains: [],
    series: tape.seriesOf(id),
  };
}

/** The bed read in the tabs a keeper pushes into it, beside its root feeders' stores. */
function bedView(bed: BedReading): FoodView {
  return {
    id: 'bed',
    name: 'Bed',
    value: bed.bare ? '—' : bed.text,
    unit: 'tabs',
    at: onScale(bed.scale, bed.tabs),
    band: null,
    tone: 'ink',
    trend: '',
    stores: storesGauge(bed.asked, bed.stores),
    sentence: bed.bare
      ? bed.asked
        ? 'A bare bottom holds nothing for roots, and takes no tab — its root feeders fill their stores from the water alone.'
        : 'A bare bottom holds nothing for roots, and takes no tab.'
      : bed.asked
        ? `Root tabs' worth of the nutrient the bed holds least of. Root feeders fill their stores from it through their roots, the store running lowest, its ${NUTRIENT_LABEL[bed.ruling]}, ${sharePercent(bed.stores.fill)} % full.`
        : "Root tabs' worth of the nutrient the bed holds least of. Nothing here feeds through its roots, so it only leaks into the water.",
    net: null,
    fills: [],
    drains: [],
    series: null,
  };
}

/** What a bloom's coverage is, in words, by the places its habitat has. */
const COVERAGE_SENTENCE: Record<AlgaeHabitat, (places: string) => string> = {
  column: (places) => `How clouded ${places} is with suspended cells, shading everything below them, the deepest most.`,
  surfaces: (places) => `How coated ${places} are, and every leaf with them, which it dims.`,
};

/** What takes a bloom out of the tank, by the verb that does. */
const REMOVAL_SENTENCE: Record<BloomRemoval, string> = {
  waterChange: 'A water change carries out the cells in the water it changes.',
  scrubAlgae: 'A scrub takes the coat off the glass.',
};

/** What a bloom does to the plants, and where the engine alerts over it. */
function lightTakenSentence(kind: AlgaeKind, state: SimulationState, taken: number): string {
  const coverage = `${said(kind, BLOOM_COVERAGE_LINE)} % coverage`;
  return state.plants.length > 0
    ? `It takes ${Math.round(taken)} % of the plants' light; past ${PLANT_LIGHT_LINE} % of it, or ${coverage}, the engine alerts.`
    : `Nothing is planted for it to shade; past ${coverage} the engine alerts.`;
}

/** A bloom's coverage, on its kind's ladder, in the tone of its `bloomLevel`. */
function bloomView(kind: AlgaeKind, coverage: number, state: SimulationState, ahead: HourAhead, taken: number, tape: Tape): ReadingView {
  const { habitat } = ALGAE[kind];
  const at = scale(DISPLAY_CEILING.algae);
  return {
    id: kind,
    name: ALGAE[kind].name,
    value: coverage.toFixed(DECIMALS[kind]),
    unit: '%',
    at: at(coverage),
    band: { from: 0, to: at(BLOOM_COVERAGE_LINE) },
    tone: toneOf(algaeReading(kind, coverage, taken).status),
    trend: projectedDrift(ahead.algae[kind].coverage - coverage),
    sentence: [
      COVERAGE_SENTENCE[habitat](namePlaces(habitatPlaces(habitat, state))),
      REMOVAL_SENTENCE[REMOVED_BY[habitat]],
      lightTakenSentence(kind, state, taken),
    ].join(' '),
    net: null,
    fills: [],
    drains: [],
    series: tape.seriesOf(kind),
  };
}

/**
 * Read the whole tank once. Everything the console draws comes out of this
 * call, so the hour the next tick settles is derived once per tick.
 */
export function readTank({ state, config, history, units }: TankInput): ReadingBook {
  const tape = tapeOf(state, history, units);
  const ahead = readHourAhead(state, config);
  const stores = plantingStores(state, config);
  const nutrients = nutrientReadings(state, config, stores);
  const bed = bedReading(state, config, stores);
  const nitrate = nutrients.find((n) => n.key === 'nitrate')!;
  const water = waterReadings(state, config, units, nitrate);
  const gases = gasReadings(state, config);
  const bacteria = bacteriaReadout(state, config, ahead);
  const waste = wasteReadout(state, ahead);
  const specimens = plantRows(state, ahead);
  const fish = readFish(state, config, ahead);
  const light = dailyLightReading(ahead);

  const read = (key: WaterReading['key']): WaterReading => water.find((r) => r.key === key)!;
  const gas = (key: GasReading['key']): GasReading => gases.find((g) => g.key === key)!;
  const nutrient = (key: Nutrient): NutrientReading =>
    nutrients.find((n) => n.key === key)!;

  const { rates } = bacteria;
  const tempBand = stockedBand(state, (data) => data.temperatureRange);
  const phBand = stockedBand(state, (data) => data.phRange);
  const ghBand = stockedBand(state, (data) => data.ghRange);
  const shares = plantLightTaken(state, config.optics);
  const taken = mapKinds((kind) => shares[kind] * 100);
  const coverage = mapKinds((kind) => READINGS[BLOOM_READING[kind]].read(state));
  const lines = alertLines(state);
  const levelLine = waterLevelAlertLine(config);
  const wasteAt = scale(DISPLAY_CEILING.waste);
  const oxygenAt = scale(DISPLAY_CEILING.oxygen);
  const co2At = scale(DISPLAY_CEILING.co2);
  const lightAt = scale(DISPLAY_CEILING.dailyLight);

  const nitrateFills: ReadingFlow[] = [
    { label: 'NOB clearing NO₂', rate: ratePerHour(rates.nitriteToNitrate, 'ppm') },
  ];

  const byId: ReadingsById = {
    waste: {
      id: 'waste',
      name: 'Waste',
      value: waste.standing.toFixed(DECIMALS.waste),
      unit: 'g',
      at: wasteAt(waste.standing),
      band: null,
      tone: 'ink',
      trend: '',
      sentence:
        'A pool with no safe line: it levels off where what is eaten, rots, settles out and is strained out matches what falls in.',
      net: netPerHour(waste.perHour - waste.rotted - waste.settled - waste.trapped - waste.grazed, 'g'),
      fills: waste.sources
        .filter((source) => source.gramsPerHour > 0)
        .map((source) => ({ label: source.label, rate: ratePerHour(source.gramsPerHour, 'g') })),
      drains: [
        { label: 'Rotting', rate: ratePerHour(-waste.rotted, 'g') },
        { label: 'Settling into the bed', rate: ratePerHour(-waste.settled, 'g') },
        ...(waste.trapped > 0 ? [{ label: 'Trapped in the filter', rate: ratePerHour(-waste.trapped, 'g') }] : []),
        ...(waste.grazed > 0 ? [{ label: 'Eaten by the colonies', rate: ratePerHour(-waste.grazed, 'g') }] : []),
      ],
      series: tape.seriesOf('waste'),
    },
    bodies: {
      id: 'bodies',
      name: 'Bodies',
      value: state.resources.carrion.grams.toFixed(DECIMALS.bodies),
      unit: 'g',
      at: wasteAt(state.resources.carrion.grams),
      band: null,
      tone: state.alertState.deadBody ? 'warn' : 'ink',
      trend: '',
      sentence: `Dead animals lie whole for a day or so and rot into ammonia over a week; others eat what they can. Over ${BODY_LINE} g the engine alerts.`,
      net: null,
      fills: [],
      drains: [],
      series: tape.seriesOf('bodies'),
    },
    ammonia: fromWater('ammonia', tape, {
      reading: read('ammonia'),
      sentence: `Safe at or under ${said('ammonia', ammoniaAlertLine(state))} ppm at this pH and temperature — where free NH₃ reaches the ${lines.ammonia.toFixed(3)} ppm the engine alerts on.`,
      net: netPerHour(rates.netAmmonia, 'ppm'),
      fills: [
        { label: 'Waste, mulm and bodies rotting', rate: ratePerHour(rates.wasteToAmmonia, 'ppm') },
        { label: 'Livestock gills', rate: ratePerHour(rates.gillsToAmmonia, 'ppm') },
        { label: 'Food rotting', rate: ratePerHour(rates.foodToAmmonia, 'ppm') },
      ],
      drains: [
        { label: 'AOB oxidising', rate: ratePerHour(-rates.ammoniaOxidised, 'ppm') },
        { label: 'Plants feeding', rate: ratePerHour(-rates.plantAmmoniaUptake, 'ppm') },
        { label: 'Algae feeding', rate: ratePerHour(-rates.algaeAmmoniaUptake, 'ppm') },
      ],
    }),
    nitrite: fromWater('nitrite', tape, {
      reading: read('nitrite'),
      sentence: `Safe at or under ${said('nitrite', lines.nitrite)} ppm — the line the engine alerts on.`,
      net: netPerHour(rates.netNitrite, 'ppm'),
      fills: [{ label: 'AOB oxidising NH₃', rate: ratePerHour(rates.ammoniaToNitrite, 'ppm') }],
      drains: [{ label: 'NOB clearing', rate: ratePerHour(-rates.nitriteToNitrate, 'ppm') }],
    }),
    nitrate: fromWater('nitrate', tape, {
      reading: read('nitrate'),
      sentence: nitrate.asked
        ? `The plants' nitrogen, beside the ammonia they take first; ${harmClause('nitrate', nitrate.ceiling, lines.nitrate)}.`
        : `Nothing planted to feed on it; ${harmClause('nitrate', nitrate.ceiling, lines.nitrate)}.`,
      fills: nitrateFills,
      drains: [],
    }),
    temperature: fromWater('temperature', tape, {
      reading: read('temperature'),
      band: tempBand
        ? { from: readingAt('temperature', tempBand.min), to: readingAt('temperature', tempBand.max) }
        : null,
      tone: toneOf(toleranceStatus(read('temperature').value, tempBand)),
      sentence: toleranceSentence(
        tempBand,
        tempBand
          ? formatTemperatureRange([tempBand.min, tempBand.max], units, DECIMALS.temperature)
          : '',
        'Nothing stocked, so nothing in the tank has a temperature to prefer.'
      ),
    }),
    ph: fromWater('ph', tape, {
      reading: read('ph'),
      band: phBand
        ? { from: readingAt('ph', phBand.min), to: readingAt('ph', phBand.max) }
        : null,
      tone: toneOf(toleranceStatus(read('ph').value, phBand)),
      sentence: toleranceSentence(
        phBand,
        phBand ? `pH ${said('ph', phBand.min)}–${said('ph', phBand.max)}` : '',
        'Nothing stocked, so nothing in the tank has a pH to prefer.'
      ),
    }),
    kh: fromWater('kh', tape, {
      reading: read('kh'),
      sentence:
        'The buffer that holds pH against CO₂. Tap water adds it, and calcite until the water is saturated with it; past that it comes back out as scale. Driftwood spends it, and aqua soil takes it up until the bed is loaded. Nitrogen moves it by its charge: ammonia arriving adds, nitrifying spends twice that, and plants and algae spend it taking ammonia and return it taking nitrate.',
    }),
    gh: fromWater('gh', tape, {
      reading: read('gh'),
      band: ghBand
        ? { from: readingAt('gh', ghBand.min), to: readingAt('gh', ghBand.max) }
        : null,
      tone: toneOf(toleranceStatus(read('gh').value, ghBand)),
      sentence: toleranceSentence(
        ghBand,
        ghBand ? `GH ${said('gh', ghBand.min)}–${said('gh', ghBand.max)} dGH` : '',
        'Nothing stocked, so nothing in the tank has a hardness to prefer.'
      ),
    }),
    level: fromWater('level', tape, {
      reading: read('level'),
      sentence: `Under ${said('level', levelLine)} % of capacity the water starts to harm livestock, and the engine alerts.`,
    }),
    oxygen: {
      id: 'oxygen',
      name: gas('oxygen').name,
      value: gas('oxygen').text,
      unit: gas('oxygen').unit,
      at: placed(gas('oxygen').value, oxygenAt),
      band: { from: oxygenAt(OXYGEN_EDGE), to: 1 },
      tone: toneOf(gas('oxygen').status),
      trend: measuredTrend(tape, 'oxygen'),
      sentence: `Under ${said('oxygen', OXYGEN_EDGE)} mg/L the engine alerts; a mid-hardiness fish takes harm lower still.`,
      net: null,
      fills: [],
      drains: [],
      series: tape.seriesOf('oxygen'),
    },
    co2: {
      id: 'co2',
      name: gas('co2').name,
      value: gas('co2').text,
      unit: gas('co2').unit,
      at: placed(gas('co2').value, co2At),
      band: { from: 0, to: co2At(lines.co2) },
      tone: toneOf(gas('co2').status),
      trend: measuredTrend(tape, 'co2'),
      sentence: `Over ${said('co2', lines.co2)} mg/L it starts to harm livestock and the engine alerts. Plants take it up, surface exchange drives it off.`,
      net: null,
      fills: [],
      drains: [],
      series: tape.seriesOf('co2'),
    },
    nitrateDemand: nutrientView('nitrateDemand', nutrient('nitrate'), lines.nitrate, tape, nitrateFills),
    phosphate: nutrientView('phosphate', nutrient('phosphate'), lines.nitrate, tape),
    potassium: nutrientView('potassium', nutrient('potassium'), lines.nitrate, tape),
    iron: nutrientView('iron', nutrient('iron'), lines.nitrate, tape),
    bed: bedView(bed),
    ...mapKinds((kind) => bloomView(kind, coverage[kind], state, ahead, taken[kind], tape)),
    dailyLight: {
      id: 'dailyLight',
      name: 'Daily light',
      value: light.text,
      unit: DAILY_LIGHT_UNIT,
      at: lightAt(light.value),
      band: light.needed > 0 ? { from: lightAt(light.needed), to: 1 } : null,
      tone: toneOf(light.status),
      trend: '',
      beside: light.need,
      sentence:
        light.needed > 0
          ? `The substrate's PAR over the day the next hour closes — the light that fills the plants' reserves. Under ${said('dailyLight', light.needed)} ${DAILY_LIGHT_UNIT} the worst-lit plant here falls short of the day its species is rated to live on, at its own height.`
          : 'Nothing planted, so nothing is asking for it.',
      net: null,
      fills: [],
      drains: [],
      series: null,
    },
  };

  const demand = nutrients.map((reading) => byId[DEMAND_ID[reading.key]]);

  return {
    ahead,
    caption: [
      state.equipment.heater.enabled ? 'heater on' : 'no heater',
      state.equipment.ato.enabled ? 'ATO on' : 'ATO off',
    ].join(' · '),
    byId,
    demand,
    nutrients,
    bed,
    bacteria,
    waste,
    nitritePeak: () => nitritePeak(state, config, ahead),
    roster: {
      fish: groupBySpecies(fish),
      fry: groupFry(fish),
      plants: groupPlantsBySpecies(specimens),
      colonies: state.colonies.map((colony, i) => colonyRow(colony, ahead.colonies[i])),
      algae: ALGAE_KINDS.map((kind) => ({
        kind: 'population',
        key: kind,
        name: byId[kind].name,
        figure: `${byId[kind].value} %`,
        caption: 'coverage',
        trend: projectedDrift(ahead.algae[kind].coverage - coverage[kind]),
        at: onScale(DISPLAY_CEILING.algae, coverage[kind]),
        band: byId[kind].band,
        ...algaeReading(kind, coverage[kind], taken[kind]),
      })),
    },
    rack: {
      devices: equipmentRows(state, bacteria, units),
      schedules: rackSchedules(state),
    },
    dose: {
      advice: doseToCover(nutrients, state, config),
      perMl: formatDose(
        doseDeltas(1, state.resources.water, config.nutrients.fertilizerFormula)
      ),
    },
  };
}
