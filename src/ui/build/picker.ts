/**
 * The construction pickers: every species the engine can stock, what it asks
 * of the tank, and how this tank would take it. A refusal is the engine's own
 * message — the capacity line comes from the action that would reject the
 * commit, never from a paraphrase of it here.
 */

import {
  checkFishCapacity,
  checkPlantFootprint,
  FISH_SPECIES_DATA,
  frySize,
  getMaxFishMass,
  grownMass,
  MAX_STOCKED_SIZE,
  PLANT_SPECIES_DATA,
  shopSize,
  stockedMass,
  livestockMass,
  type FishSpeciesData,
  type FishSpecies,
  type PlantSpecies,
  type SimulationState,
} from '../../simulation/index.js';
import { livestockDefaults } from '../../simulation/config/index.js';
import { READINGS } from '../../readings/index.js';
import { feedsFromBed, figure, printsAsZero, TAB_DECIMALS, type BedReading, type Status } from '../run';
import { bioload } from './stocking.js';
import { lightTier } from './scape.js';
import {
  formatTemperature,
  formatTemperatureRange,
  type UnitSystem,
} from '../utils/units.js';

export type PickerKind = 'fish' | 'plant';

export interface FishOrder {
  count: number;
  /** Days old the shop sells at. */
  shopAgeDays: number;
  /** % of grown length; null for each species' own shop size. */
  size: number | null;
}

export interface PickerOption {
  species: FishSpecies | PlantSpecies;
  name: string;
  /** What the species wants — the bands a heater and a light get set by. */
  demand: string;
  /** How this tank suits it, in the tank's own figures. */
  fit: string;
  status: Status;
  /** How many more of these the tank can physically take. */
  headroom: number;
  /** Why none can go in, in the engine's words. */
  refusal: string | null;
  /** What to know before committing that the rows don't say. */
  note: string | null;
}

export const FISH_SPECIES: FishSpecies[] = Object.keys(FISH_SPECIES_DATA) as FishSpecies[];

/** The keeper's size for a species, the shop's own where none is named, held from its hatchling's, rounded up to a whole percent, to the most a shop sells. */
export function stockingSize(species: FishSpecies, size: number | null, shopAgeDays: number): number {
  return Math.min(MAX_STOCKED_SIZE, Math.max(Math.ceil(frySize(species)), size ?? shopSize(species, { shopAgeDays })));
}

export const PLANT_SPECIES: PlantSpecies[] = Object.keys(PLANT_SPECIES_DATA) as PlantSpecies[];

/** Where the tank sits outside a band the species is harmed beyond, and by how many band-widths. */
interface Miss {
  text: string;
  by: number;
}

function outside(value: number | null, [low, high]: [number, number]): number {
  if (value === null) return 0;
  const span = high - low || 1;
  return value < low ? (low - value) / span : value > high ? (value - high) / span : 0;
}

/**
 * Every band the engine harms this species past — temperature, pH, GH and
 * flow — read against the tank as it stands, the widest miss first.
 */
function misses(state: SimulationState, data: FishSpeciesData, units: UnitSystem): Miss[] {
  const r = state.resources;
  const temperature = r.temperature;
  const ph = READINGS.ph.read(state);
  const gh = READINGS.gh.read(state);
  const turnover = r.water > 0 ? r.flow / r.water : 0;
  const [phLow, phHigh] = data.phRange;
  const [ghLow, ghHigh] = data.ghRange;

  return [
    {
      text: `wants ${formatTemperatureRange(data.temperatureRange, units)} — tank holds ${formatTemperature(temperature, units)}`,
      by: outside(temperature, data.temperatureRange),
    },
    {
      text: `wants pH ${phLow.toFixed(1)}–${phHigh.toFixed(1)} — tank holds ${figure(ph, 2)}`,
      by: outside(ph, data.phRange),
    },
    {
      text: `wants GH ${ghLow}–${ghHigh} — tank holds ${figure(gh, 1)}`,
      by: outside(gh, data.ghRange),
    },
    {
      text: `wants flow to ${data.maxTurnover} ×/h — tank turns ${turnover.toFixed(1)} ×/h`,
      by: turnover > data.maxTurnover ? (turnover - data.maxTurnover) / data.maxTurnover : 0,
    },
  ]
    .filter((miss) => miss.by > 0)
    .sort((a, b) => b.by - a.by);
}

function fishOption(
  state: SimulationState,
  species: FishSpecies,
  { count, size: asked, shopAgeDays }: FishOrder,
  units: UnitSystem
): PickerOption {
  const size = stockingSize(species, asked, shopAgeDays);
  const data = FISH_SPECIES_DATA[species];
  const [phLow, phHigh] = data.phRange;
  const [ghLow, ghHigh] = data.ghRange;
  const [worst] = misses(state, data, units);

  const capacity = checkFishCapacity(state, species, size);
  const headroom = Math.max(
    0,
    Math.floor((getMaxFishMass(state.tank.capacity) - livestockMass(state)) / stockedMass(species, size))
  );

  const load = bioload(state, state.tank.capacity, { species, count });

  return {
    species,
    name: data.name,
    demand:
      `${Number(grownMass(species).toPrecision(2))} g adult · pH ${phLow.toFixed(1)}–${phHigh.toFixed(1)} · ` +
      `GH ${ghLow}–${ghHigh} · ` +
      `flow to ${data.maxTurnover} ×/h`,
    fit: worst ? worst.text : `in band · bioload ${load.ratio.toFixed(1)}× after`,
    status: worst ? 'warn' : load.status === 'ok' ? 'neutral' : load.status,
    headroom,
    refusal: capacity.ok ? null : capacity.message,
    note: 'Sex is random.',
  };
}

/** A root feeder's word on a bed with nothing in it for its roots. */
function rootNote(species: PlantSpecies, bed: BedReading): string | null {
  if (!feedsFromBed(species)) return null;
  if (bed.bare) return 'Its roots have no bed to feed from.';
  return printsAsZero(bed.tabs, TAB_DECIMALS) ? 'Its roots need tabs — the bed is empty.' : null;
}

function plantOption(
  state: SimulationState,
  species: PlantSpecies,
  bed: BedReading
): PickerOption {
  const data = PLANT_SPECIES_DATA[species];
  const footprint = checkPlantFootprint(state.plants, species, state.tank.capacity);

  return {
    species,
    name: data.name,
    demand: `${data.nutrientDemand} demand · ${lightTier(species)} light · ${data.co2Requirement} CO₂`,
    fit: `${Math.floor(footprint.free)} cm² of floor free`,
    status: footprint.ok ? 'neutral' : 'warn',
    headroom: Math.floor(footprint.free / footprint.needed),
    refusal: footprint.ok ? null : footprint.message,
    note: rootNote(species, bed),
  };
}

/** Every species of one kind, read against the tank as it stands. */
export function pickerOptions(
  kind: PickerKind,
  state: SimulationState,
  units: UnitSystem,
  bed: BedReading,
  order: FishOrder = { count: 1, size: null, shopAgeDays: livestockDefaults.shopAgeDays }
): PickerOption[] {
  return kind === 'fish'
    ? FISH_SPECIES.map((species) => fishOption(state, species, order, units))
    : PLANT_SPECIES.map((species) => plantOption(state, species, bed));
}
