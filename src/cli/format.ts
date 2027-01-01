/**
 * Output formatters for `sim observe` (markdown) and `sim trace` (CSV).
 */

import {
  ALGAE,
  ALGAE_KINDS,
  COLONY_SPECIES_DATA,
  HOURS_PER_DAY,
  OXYGEN_EDGE,
  alertLines,
  colonisableSurface,
  colonyMass,
  dailyLightIntegral,
  headCount,
  kitDkh,
  runHour,
  unitParams,
  wellFed,
  type Hour,
  type SimulationState,
  type VitalityResult,
} from '../simulation/index.js';
import type { TunableConfig } from '../simulation/config/index.js';
import { nutrientAlert } from './nutrients.js';
import type { Session } from './session.js';
import { cellCount } from './units.js';
import type { History } from '../keeper/index.js';
import { BLOOM_READING, READINGS, READING_IDS, isCycled, plantingStores, type Reading, type ReadingId } from '../readings/index.js';

function round(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

const marker = (flagged: boolean): string => (flagged ? ' !' : '');

/** A share as a percentage, rounded down, so it never reads a line it has not reached. */
const sharePercent = (share: number): number => Math.floor(share * 100);

/** Points of condition a day an organism has to be losing to count as sick. */
const SICK_LOSS_PER_DAY = 0.05;

/** How many lose condition over the hour ahead. */
function sick(conditions: readonly number[], ahead: readonly VitalityResult[]): string {
  const count = conditions.filter((condition, i) => (condition - ahead[i].newCondition) * HOURS_PER_DAY >= SICK_LOSS_PER_DAY).length;
  return count > 0 ? ` · ${count} sick` : '';
}

/** The planting's mean reserve. */
function meanReserve(state: SimulationState, config: TunableConfig): number {
  const reserve = state.plants.reduce((sum, plant) => sum + wellFed(plant.budget, unitParams(plant, config.plants)), 0);
  return reserve / state.plants.length;
}

/** The day of light at the bed, against what the plant furthest from its need would take there. */
function dailyLight({ settled, flora }: Hour): string {
  const day = `daily ${dailyLightIntegral(settled.resources.lightByHour).toFixed(2)} mol/m²/d`;
  if (flora.light.length === 0) return day;
  const worst = flora.light.reduce((a, b) => (b.substrateEdge > a.substrateEdge ? b : a));
  return `${day} (need ${worst.substrateEdge.toFixed(2)})${marker(worst.needShare < 1)}`;
}

/** The plants' store that runs its Droop limit lowest over both pools, and what the tank's nutrients say, where anything is planted. */
function storesLine(state: SimulationState, config: TunableConfig): string {
  if (state.plants.length === 0) return '';
  const pools = plantingStores(state, config);
  const [lowest] = [pools.water, pools.bed].flatMap((pool) => (pool ? Object.values(pool) : [])).sort((a, b) => a.limit - b.limit);
  const alert = nutrientAlert(state, pools, config);
  return `${lowest ? ` · stores ${sharePercent(lowest.fill)}%` : ''}${alert ? ` · ${alert}${marker(true)}` : ''}`;
}

/** Render a compact markdown snapshot of the current session. */
export function renderObserve({ state, config, name: title }: Session): string {
  const day = Math.floor(state.tick / HOURS_PER_DAY) + 1;
  const name = title ? `"${title}"` : '(unnamed)';

  const read = (id: ReadingId): number | null => {
    const { read }: Reading = READINGS[id];
    const value = read(state, config);
    return id === 'kh' && value !== null ? kitDkh(value) : value;
  };
  const shown = (id: ReadingId, digits: number): string => {
    const value = read(id);
    return value === null ? '—' : String(round(value, digits));
  };
  const lines = alertLines(state);
  const isOver = (id: ReadingId, line: number): boolean => (read(id) ?? 0) > line;
  const isAirless = (read('o2') ?? Infinity) < OXYGEN_EDGE;

  const ahead = runHour(state, config);
  const ceiling = colonisableSurface(state) * config.nitrogenCycle.bacteriaPerCm2;
  const colony = (guild: 'aob' | 'nob'): string => {
    const count = READINGS[guild].read(state);
    const filled = ceiling > 0 ? `${round(Math.min(100, (100 * count) / ceiling), 1)}% of ceiling` : 'no biofilm';
    return `${cellCount(count)} (${filled}, ${cellCount(READINGS[`media_${guild}`].read(state))} on media)`;
  };

  return [
    `# Session: ${name} · Day ${day} · Tick ${state.tick}`,
    '',
    `Tank: ${state.tank.capacity}L @ ${shown('temp', 1)}°C · pH ${shown('ph', 2)} · KH ${shown('kh', 1)} dKH · GH ${shown('gh', 1)} dGH · water ${round(state.resources.water, 1)}L (${shown('level', 0)}%)`,
    '',
    '**Nitrogen**',
    `- NH3: ${shown('tan', 3)} ppm${marker(isOver('nh3', lines.ammonia))}`,
    `- NO2: ${shown('no2', 3)} ppm${marker(isOver('no2', lines.nitrite))}`,
    `- NO3: ${shown('no3', 2)} ppm${marker(isOver('no3', lines.nitrate))}`,
    `- Biofilter: ${isCycled(state, ahead, config) ? 'cycled' : 'uncycled'} · AOB ${colony('aob')} · NOB ${colony('nob')}`,
    '',
    `**Gases** O2 ${shown('o2', 2)} · CO2 ${shown('co2', 2)} mg/L${marker(isAirless || isOver('co2', lines.co2))}`,
    `**Light** ${shown('light', 0)} PAR · ${dailyLight(ahead)}`,
    `**Nutrients** PO4 ${shown('po4', 3)} · K ${shown('k', 2)} · Fe ${shown('fe', 3)} ppm${storesLine(state, config)}`,
    `**Other** waste ${shown('waste', 2)}g · ${ALGAE_KINDS.map(
      (kind) =>
        `${ALGAE[kind].name.toLowerCase()} ${shown(BLOOM_READING[kind], 1)} (condition ${round(state.algae[kind].condition, 0)}%)`
    ).join(' · ')} · food ${shown('food', 2)}g · bodies ${shown('bodies', 2)}g · filter ${shown('filter_flow', 0)} L/h, ${shown('debris', 2)}g trapped`,
    '',
    `**Fish (${state.fish.length})** ${state.fish.length ? `avg health ${shown('fish_health', 0)}%` : '—'}${sick(
      state.fish.map(({ health }) => health),
      ahead.livestock.vitalities
    )}`,
    ...state.colonies.map(
      (colony) =>
        `**${COLONY_SPECIES_DATA[colony.species].name} (~${Math.round(headCount(colony))})** ${round(colonyMass(colony), 2)}g · condition ${round(colony.condition, 0)}%`
    ),
    `**Plants (${state.plants.length})** ${
      state.plants.length ? `avg condition ${shown('plant_cond', 0)}% · reserve ${sharePercent(meanReserve(state, config))}%` : '—'
    }${sick(
      state.plants.map(({ condition }) => condition),
      ahead.flora.vitalities
    )}`,
  ].join('\n');
}

/** What a trace takes a column of: the tick and every reading the history records. */
export const TRACE_FIELDS: readonly string[] = ['tick', ...READING_IDS];

const isReading = (field: string): field is ReadingId => Object.hasOwn(READINGS, field);

export interface TraceOptions {
  fields: string[];
  every?: number; // in ticks
  last?: number; // window in ticks
}

/** A history as CSV, a row a sample, a reading the tank had nothing to give left blank. */
export function renderTrace({ ticks, readings }: History, { fields, every = 1, last }: TraceOptions): string {
  const columns = fields.filter((field) => field !== 'tick');
  const unknown = columns.find((field) => !isReading(field));
  if (unknown !== undefined) throw new Error(`Unknown trace field "${unknown}". Valid: ${TRACE_FIELDS.join(', ')}.`);

  const from = last === undefined ? -Infinity : (ticks.at(-1) ?? 0) - last;
  const rows = ticks.flatMap((tick, i) => {
    if (tick <= from || tick % every !== 0) return [];
    const values = columns.filter(isReading).map((id) => readings[id][i] ?? null);
    return [[tick, ...values.map((value) => (value === null ? '' : round(value, 4)))].join(',')];
  });
  return [['tick', ...columns].join(','), ...rows].join('\n');
}
