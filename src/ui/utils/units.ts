/**
 * Unit system utilities for temperature and volume conversion.
 *
 * Metric: Celsius & Liters
 * Imperial: Fahrenheit & Gallons
 */

/* eslint-disable no-undef */
// Browser globals are available in the UI runtime environment

import type { QuantityFormat } from '../../simulation/index.js';

export type UnitSystem = 'metric' | 'imperial';

const LITERS_PER_GALLON = 3.785411784;

/** Coverage prints in whole percent. */
export const COVERAGE_DECIMALS = 0;

function celsiusToFahrenheit(celsius: number): number {
  return (celsius * 9) / 5 + 32;
}

function fahrenheitToCelsius(fahrenheit: number): number {
  return ((fahrenheit - 32) * 5) / 9;
}

function litersToGallons(liters: number): number {
  return liters / LITERS_PER_GALLON;
}

function gallonsToLiters(gallons: number): number {
  return gallons * LITERS_PER_GALLON;
}

export function formatTemperature(celsius: number, system: UnitSystem, precision = 1): string {
  if (system === 'imperial') {
    const fahrenheit = celsiusToFahrenheit(celsius);
    return `${fahrenheit.toFixed(precision)}°F`;
  }
  return `${celsius.toFixed(precision)}°C`;
}

export function formatVolume(liters: number, system: UnitSystem, precision = 1): string {
  if (system === 'imperial') {
    const gallons = litersToGallons(liters);
    return `${gallons.toFixed(precision)} gal`;
  }
  return `${liters.toFixed(precision)} L`;
}

export function logQuantityIn(system: UnitSystem): QuantityFormat {
  return (quantity) => {
    switch (quantity.kind) {
      case 'volume':
        return formatVolume(quantity.liters, system);
      case 'temperature':
        return formatTemperature(quantity.celsius, system);
      case 'mass':
        return `${quantity.grams.toFixed(2)} g`;
      case 'coverage':
        return `${quantity.percent.toFixed(COVERAGE_DECIMALS)} %`;
    }
  };
}

/**
 * Format a temperature tolerance band for display — one unit label for the pair.
 */
export function formatTemperatureRange(
  [low, high]: [number, number],
  system: UnitSystem,
  precision = 0
): string {
  const lo = toDisplayTemperature(low, system).toFixed(precision);
  const hi = toDisplayTemperature(high, system).toFixed(precision);
  return `${lo}–${hi}${getTemperatureUnit(system)}`;
}

/**
 * Format a temperature difference — a gap or a rate, not a point on the
 * scale, so the conversion scales without the freezing-point offset.
 */
export function formatTemperatureDelta(
  celsius: number,
  system: UnitSystem,
  precision = 1
): string {
  const value = system === 'imperial' ? (celsius * 9) / 5 : celsius;
  return `${value.toFixed(precision)}${getTemperatureUnit(system)}`;
}

export function getTemperatureUnit(system: UnitSystem): string {
  return system === 'imperial' ? '°F' : '°C';
}

export function getVolumeUnit(system: UnitSystem): string {
  return system === 'imperial' ? 'gal' : 'L';
}

export function toInternalTemperature(value: number, system: UnitSystem): number {
  return system === 'imperial' ? fahrenheitToCelsius(value) : value;
}

export function toDisplayTemperature(celsius: number, system: UnitSystem): number {
  return system === 'imperial' ? celsiusToFahrenheit(celsius) : celsius;
}

export function toInternalVolume(value: number, system: UnitSystem): number {
  return system === 'imperial' ? gallonsToLiters(value) : value;
}

export function toDisplayVolume(liters: number, system: UnitSystem): number {
  return system === 'imperial' ? litersToGallons(liters) : liters;
}

/**
 * Detect preferred unit system from browser locale.
 * Countries using imperial: US, Liberia, Myanmar (Burma).
 */
export function detectUnitSystem(): UnitSystem {
  try {
    // Get user's locale
    const locale = navigator.language || (navigator as { userLanguage?: string }).userLanguage || 'en';

    // Extract country code (e.g., 'en-US' -> 'US')
    const parts = locale.split('-');
    const country = parts.length > 1 ? parts[1].toUpperCase() : '';

    // Countries that primarily use imperial units for everyday measurements
    const imperialCountries = ['US', 'LR', 'MM'];

    if (imperialCountries.includes(country)) {
      return 'imperial';
    }
  } catch {
    // navigator may not be available in some environments
  }

  return 'metric';
}

// ============================================================================
// Tank Size Presets
// ============================================================================

export interface TankSizeOption {
  liters: number;
  display: string;
}

/** Metric tank sizes - round liter values */
const METRIC_TANK_SIZES = [20, 40, 75, 150, 200, 300, 400];

/** Imperial tank sizes - round gallon values */
const IMPERIAL_TANK_SIZES = [5, 10, 20, 40, 55, 75, 100];

/**
 * The sizes a tank can be resized to: the round ones in the reader's system,
 * plus `capacity` itself wherever it is not one of them — a picker offers only
 * what it can set, and must read back the tank it is standing on.
 */
export function getTankSizeOptions(system: UnitSystem, capacity?: number): TankSizeOption[] {
  const sizes: TankSizeOption[] =
    system === 'imperial'
      ? IMPERIAL_TANK_SIZES.map((gallons) => ({
          liters: gallonsToLiters(gallons),
          display: `${gallons} gal`,
        }))
      : METRIC_TANK_SIZES.map((liters) => ({ liters, display: `${liters} L` }));

  if (capacity === undefined || sizes.some((size) => size.liters === capacity)) return sizes;
  return [...sizes, { liters: capacity, display: formatVolume(capacity, system, 1) }].sort(
    (a, b) => a.liters - b.liters
  );
}

// ============================================================================
// Flow Rate Utilities (GPH / L/h)
// ============================================================================

const LITERS_PER_HOUR_PER_GPH = 3.785411784;

function lphToGph(lph: number): number {
  return lph / LITERS_PER_HOUR_PER_GPH;
}

function formatFlow(lph: number, system: UnitSystem, round: (value: number) => number): string {
  if (system === 'imperial') {
    return `${round(lphToGph(lph))} GPH`;
  }
  return `${round(lph)} L/h`;
}

/**
 * Format a flow rate for display. Takes the engine's own unit (L/h) so every
 * caller passes an engine value and rounds once, in the reader's units.
 */
export function formatFlowRate(lph: number, system: UnitSystem): string {
  return formatFlow(lph, system, Math.round);
}

/**
 * The pair a shortfall is stated in: what a device moves, and what the tank
 * asks of it. They round apart so that a real deficit — however small, and in
 * whichever units the reader has chosen — never renders as one number twice.
 */
export function formatDeliveredFlow(lph: number, system: UnitSystem): string {
  return formatFlow(lph, system, Math.floor);
}

export function formatRequiredFlow(lph: number, system: UnitSystem): string {
  return formatFlow(lph, system, Math.ceil);
}
