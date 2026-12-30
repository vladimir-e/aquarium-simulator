/**
 * Output formatters for `sim observe` (markdown) and `sim trace` (CSV).
 */

import {
  ALGAE,
  ALGAE_KINDS,
  bloomCoverage,
  COLONY_SPECIES_DATA,
  colonyMass,
  headCount,
  getDgh,
  getPh,
  kitDkh,
  unitParams,
  wellFed,
  type SimulationState,
} from '../simulation/index.js';
import { NUTRIENTS, type TunableConfig } from '../simulation/config/index.js';
import { ammoniaAlertLine } from '../simulation/alerts/index.js';
import { alertLines } from '../simulation/livestock/tolerance.js';
import {
  bacteriaReadout,
  classifyAmmonia,
  classifyVital,
  colonyCount,
  cycleWord,
  dailyLightReading,
  bedReading,
  nutrientAlert,
  nutrientReadings,
  plantingStores,
  plantRows,
  readFish,
  readHourAhead,
  sharePercent,
  DAILY_LIGHT_UNIT,
  type Colony,
  type Status,
} from '../ui/run/index.js';
import type { Session } from './session.js';
import type { History } from '../keeper/index.js';
import { READINGS, READING_IDS, type ReadingId } from '../readings/index.js';

/** Convert a mass (mg) to concentration (ppm) given water volume (L). */
function toPpm(massMg: number, waterL: number): number {
  if (waterL <= 0) return 0;
  return massMg / waterL;
}

function round(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function marker(...statuses: Status[]): string {
  return statuses.some((status) => status === 'warn' || status === 'alert') ? ' !' : '';
}

function sick(readings: { sick: boolean }[]): string {
  const count = readings.filter((reading) => reading.sick).length;
  return count > 0 ? ` · ${count} sick` : '';
}

/** The planting's mean reserve. */
function meanReserve(state: SimulationState, config: TunableConfig): number {
  const reserve = state.plants.reduce((sum, plant) => sum + wellFed(plant.budget, unitParams(plant, config.plants)), 0);
  return reserve / state.plants.length;
}

/** The plants' store that runs its Droop limit lowest over both pools, and what the tank's nutrients say, where anything is planted. */
function storesLine(state: SimulationState, config: TunableConfig): string {
  if (state.plants.length === 0) return '';
  const pools = plantingStores(state, config);
  const [lowest] = [pools.water, pools.bed]
    .filter((pool) => pool.asked)
    .flatMap((pool) => NUTRIENTS.map((n) => ({ limit: pool.limit[n], fill: pool.stores[n].fill })))
    .sort((a, b) => a.limit - b.limit);
  const alert = nutrientAlert(nutrientReadings(state, config, pools), bedReading(state, config, pools));
  const stores = lowest ? ` · stores ${sharePercent(lowest.fill)}%` : '';
  return alert ? `${stores} · ${alert.text}${marker(alert.status)}` : stores;
}

/** Render a compact markdown snapshot of the current session. */
export function renderObserve(session: Session): string {
  const state: SimulationState = session.state;
  const r = state.resources;
  const day = Math.floor(state.tick / 24) + 1;
  const name = session.name ? `"${session.name}"` : '(unnamed)';

  const nh3 = toPpm(r.ammonia, r.water);
  const no2 = toPpm(r.nitrite, r.water);
  const no3 = toPpm(r.nitrate, r.water);
  const po4 = round(toPpm(r.phosphate, r.water), 3);

  const waterPct = Math.round((r.water / state.tank.capacity) * 100);
  const ahead = readHourAhead(state, session.config);
  const daily = dailyLightReading(ahead);
  const avgFishHealth = state.fish.length
    ? Math.round(
        state.fish.reduce((s, f) => s + f.health, 0) / state.fish.length
      )
    : 0;
  const avgPlantCondition = state.plants.length
    ? Math.round(
        state.plants.reduce((s, p) => s + p.condition, 0) / state.plants.length
      )
    : 0;

  const bacteria = bacteriaReadout(state, session.config, ahead);
  const colony = (of: Colony): string =>
    `${colonyCount(of.count)} (${of.ceiling > 0 ? `${round(of.pct, 1)}% of ceiling` : 'no biofilm'}, ${colonyCount(of.onMedia)} on media)`;

  const alerting = alertLines(state);
  const lines: string[] = [
    `# Session: ${name} · Day ${day} · Tick ${state.tick}`,
    '',
    `Tank: ${state.tank.capacity}L @ ${round(r.temperature, 1)}°C · pH ${round(
      getPh(r),
      2
    )} · KH ${round(kitDkh(r.kh, r.water), 1)} dKH · GH ${round(getDgh(r.gh, r.water), 1)} dGH · water ${round(r.water, 1)}L (${waterPct}%)`,
    '',
    '**Nitrogen**',
    `- NH3: ${round(nh3, 3)} ppm${marker(classifyAmmonia(nh3, ammoniaAlertLine(state)))}`,
    `- NO2: ${round(no2, 3)} ppm${marker(classifyVital('nitrite', no2, alerting))}`,
    `- NO3: ${round(no3, 2)} ppm${marker(classifyVital('nitrate', no3, alerting))}`,
    `- Biofilter: ${cycleWord(bacteria.cycled)} · AOB ${colony(bacteria.aob)} · NOB ${colony(bacteria.nob)}`,
    '',
    `**Gases** O2 ${round(r.oxygen, 2)} · CO2 ${round(r.co2, 2)} mg/L${marker(
      classifyVital('oxygen', r.oxygen, alerting),
      classifyVital('co2', r.co2, alerting)
    )}`,
    `**Light** ${Math.round(r.light)} PAR · daily ${daily.text} ${DAILY_LIGHT_UNIT}${
      daily.need ? ` (${daily.need})` : ''
    }${marker(daily.status)}`,
    `**Nutrients** PO4 ${po4} · K ${round(toPpm(r.potassium, r.water), 2)} · Fe ${round(
      toPpm(r.iron, r.water),
      3
    )} ppm${storesLine(state, session.config)}`,
    `**Other** waste ${round(r.waste.grams, 2)}g · ${ALGAE_KINDS.map(
      (kind) =>
        `${ALGAE[kind].name.toLowerCase()} ${round(bloomCoverage(state, kind), 1)} (condition ${round(state.algae[kind].condition, 0)}%)`
    ).join(' · ')} · food ${round(r.food.grams, 2)}g`,
    '',
    `**Fish (${state.fish.length})** ${
      state.fish.length ? `avg health ${avgFishHealth}%` : '—'
    }${sick(readFish(state, session.config, ahead))}`,
    ...state.colonies.map(
      (colony) =>
        `**${COLONY_SPECIES_DATA[colony.species].name} (~${Math.round(headCount(colony))})** ${round(colonyMass(colony), 2)}g · condition ${round(colony.condition, 0)}%`
    ),
    `**Plants (${state.plants.length})** ${
      state.plants.length
        ? `avg condition ${avgPlantCondition}% · reserve ${sharePercent(meanReserve(state, session.config))}%`
        : '—'
    }${sick(plantRows(state, ahead))}`,
  ];

  return lines.join('\n');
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
