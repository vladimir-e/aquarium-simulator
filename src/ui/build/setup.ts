/**
 * What Setup states: whether the tank still matches the preset it came from,
 * what the environment fields imply, and what the destructive actions cost.
 * Drift is measured against the state the engine itself creates from the
 * preset's kit, so the tank is never compared to a second description of it.
 */

import {
  ambientTemperature,
  calculateEvaporationRatePerDay,
  calculateTemperatureDrift,
  type LidType,
  type SimulationState,
} from '../../simulation/index.js';
import type { TunableConfig } from '../../simulation/config/index.js';
import { PRESETS, emptyTank, type Preset, type PresetId } from '../../presets/authoring.js';
import { formatElapsed } from '../utils/clock.js';
import { formatTemperatureDelta, formatVolume, type UnitSystem } from '../utils/units.js';

/** Lids in the order the picker offers them. */
export const LID_TYPES: readonly LidType[] = ['none', 'mesh', 'full', 'sealed'];

/** The lid in prose, for the picker that sets it and the row that reads it. */
export const LID_LABEL: Record<LidType, string> = {
  none: 'no lid',
  mesh: 'mesh lid',
  full: 'full lid',
  sealed: 'sealed lid',
};

/**
 * The tank, environment and equipment a preset configures, flattened to
 * primitives — minus what the engine drives on its own (`isOn`, `dosedToday`)
 * and the ids it mints per hardscape item.
 */
function presetSettings(state: SimulationState): string {
  const e = state.equipment;
  const schedule = (s: { startHour: number; duration: number }): number[] => [s.startHour, s.duration];

  return JSON.stringify({
    capacity: state.tank.capacity,
    room: state.environment.roomTemperature,
    tapTemperature: state.environment.tapWaterTemperature,
    tapKh: state.environment.tapKh,
    tapGh: state.environment.tapGh,
    heater: [e.heater.enabled, e.heater.targetTemperature, e.heater.wattage],
    lid: e.lid.type,
    ato: e.ato.enabled,
    filter: [e.filter.enabled, e.filter.type],
    powerhead: [e.powerhead.enabled, e.powerhead.flowRateGPH],
    substrate: e.substrate.type,
    hardscape: e.hardscape.items.map((item) => item.type).sort(),
    light: [e.light.enabled, e.light.par, ...schedule(e.light.schedule)],
    co2: [e.co2Generator.enabled, e.co2Generator.bubbleRate, ...schedule(e.co2Generator.schedule)],
    airPump: e.airPump.enabled,
    autoDoser: [e.autoDoser.enabled, e.autoDoser.doseAmountMl, e.autoDoser.startHour],
    autoFeeder: [e.autoFeeder.enabled, e.autoFeeder.amount, e.autoFeeder.startHour],
  });
}

const PRESET_SETTINGS = new Map<PresetId, string>(
  PRESETS.map((preset) => [preset.id, presetSettings(emptyTank(preset))])
);

/**
 * Whether the tank has moved away from the preset it was built from. Derived
 * rather than tracked, so a change and its undo cancel out and a reload cannot
 * lose it.
 */
export function driftsFromPreset(state: SimulationState, presetId: PresetId): boolean {
  return presetSettings(state) !== PRESET_SETTINGS.get(presetId);
}

export interface EnvironmentNotes {
  /** What the lid lets the tank lose, at the temperatures it is standing on. */
  lid: string;
  /** What the room does to the water between ticks. */
  room: string;
}

/** What the environment fields do to the tank, in the engine's own terms. */
export function environmentNotes(
  state: SimulationState,
  config: TunableConfig,
  units: UnitSystem
): EnvironmentNotes {
  const { resources } = state;
  const evaporation = calculateEvaporationRatePerDay(state, config.evaporation);
  const drift = calculateTemperatureDrift(
    resources.temperature,
    ambientTemperature(state, config.temperature),
    resources.water,
    config.temperature
  );

  return {
    lid: evaporation === 0 ? 'nothing evaporates' : `${evaporation.toFixed(1)} %/d evaporates`,
    room:
      drift === 0
        ? 'the water is already there'
        : `the water drifts ${formatTemperatureDelta(Math.abs(drift), units)}/h toward it`,
  };
}

/**
 * A resize does not stretch the tank — it builds a new one and moves the
 * fittings across, so it costs everything that lives in it.
 */
export function resizeConsequence(capacity: number, units: UnitSystem): string {
  return `Rebuilding at ${formatVolume(capacity, units, 0)} sets up a new, empty tank with these fittings — the clock, the water, the biofilter, the fish and plants, and this run's charts all go.`;
}

/** What the tank holds that another in its place takes with it. */
function atStake(state: SimulationState): string[] {
  const stake: string[] = [];
  if (state.tick > 0) stake.push(formatElapsed(state.tick));
  if (state.fish.length > 0) stake.push(`${state.fish.length} fish`);
  if (state.plants.length > 0) {
    stake.push(`${state.plants.length} plant${state.plants.length === 1 ? '' : 's'}`);
  }
  if (state.colonies.length > 0) {
    stake.push(`${state.colonies.length} ${state.colonies.length === 1 ? 'colony' : 'colonies'}`);
  }
  return stake;
}

/** Whether a rebuild has anything to take: a new tank with nothing in it is what a rebuild builds. */
export function resizeDestroys(state: SimulationState): boolean {
  return atStake(state).length > 0;
}

export function presetLoadMessage({ name, age }: Preset, state: SimulationState): string {
  const standing = age === 0 ? 'new' : `${age} days in`;
  const stake = atStake(state);
  const loss =
    stake.length === 0
      ? ''
      : ` This one — ${stake.join(' · ')} — goes, water chemistry and biofilter with it.`;

  return `Opens “${name}” as it was grown, ${standing}.${loss}`;
}
