/**
 * Logging utilities for the simulation.
 * Provides types and helpers for creating log entries.
 */

import type { Alteration } from '../actions/types.js';
import type { Death } from './deaths.js';
import type { FaultTold } from './tank-log.js';

/** An error is the engine's own: a transfer that took its stock past a bound. */
export type LogSeverity = 'info' | 'warning' | 'error';

/**
 * Machine-readable discriminator for log entries that game consumers
 * need to detect reliably (the free-text `message` is for humans only).
 * Absent on incidental logs; present on every lifecycle moment a
 * downstream system reacts to.
 */
export type Happening =
  | 'fry-born' // a livebearer gave birth to the brood she carried — fry added
  | 'eggs-laid' // a brood — a clutch was laid or conceived
  | 'eggs-hatched' // a laid clutch finished developing — fry added
  | 'plant-propagated' // its offshoot buffer bought a new unit — a runner, plantlet or rhizome branch
  | 'fry-sold' // the sell-fry action removed every fry at once
  | 'fed'; // a feeding by hand, the food put in its first quantity

/** Every event, those of a `Death`, an `Alteration` and a `FaultTold` among them: their entries carry what it died of, what was altered and what fell short as data. */
export type LogEvent = Happening | Death['event'] | Alteration['event'] | FaultTold['event'];

/** A figure a log line states, kept in engine units so each reader renders it in its own. */
export type LogQuantity =
  | { kind: 'volume'; liters: number }
  | { kind: 'temperature'; celsius: number }
  | { kind: 'mass'; grams: number }
  | { kind: 'coverage'; percent: number };

interface LogLine {
  /** Simulation tick when event occurred */
  tick: number;
  /** System/component emitting event (e.g., 'user', 'heater', 'evaporation') */
  source: string;
  /** Severity level */
  severity: LogSeverity;
  /** Human-readable description; `{0}`, `{1}`… stand for its `quantities` — read it through `logText`. */
  message: string;
  quantities?: LogQuantity[];
  /** Organisms an event accounts for when it isn't one-per-entry (fry born,
   * eggs hatched, fry sold), so consumers get the magnitude, not just the kind. */
  count?: number;
}

/** A line of the log, its `event` the typed discriminator for consumers that detect events programmatically. */
export type LogEntry = LogLine & ({ event?: Happening } | Death | Alteration | FaultTold);

export type LogText = Pick<LogLine, 'message' | 'quantities'>;

export const liters = (value: number): LogQuantity => ({ kind: 'volume', liters: value });
export const celsius = (value: number): LogQuantity => ({ kind: 'temperature', celsius: value });
export const grams = (value: number): LogQuantity => ({ kind: 'mass', grams: value });
export const coverage = (value: number): LogQuantity => ({ kind: 'coverage', percent: value });

/** A log line whose figures stay quantities: measured`Topped off: +${liters(x)}`. A line put inside one brings its own. */
export function measured(
  parts: TemplateStringsArray,
  ...values: (string | number | LogQuantity | LogText)[]
): LogText {
  const quantities: LogQuantity[] = [];
  const message = parts.reduce((text, part, i) => {
    const value = values[i - 1];
    if (typeof value !== 'object') return `${text}${value}${part}`;
    if ('message' in value) {
      const before = quantities.length;
      quantities.push(...(value.quantities ?? []));
      const inner = value.quantities ? value.message.replace(/\{(\d+)\}/g, (_, index: string) => `{${before + Number(index)}}`) : value.message;
      return `${text}${inner}${part}`;
    }
    quantities.push(value);
    return `${text}{${quantities.length - 1}}${part}`;
  });
  return quantities.length > 0 ? { message, quantities } : { message };
}

export type QuantityFormat = (quantity: LogQuantity) => string;

export const metricQuantity: QuantityFormat = (quantity) => {
  switch (quantity.kind) {
    case 'volume':
      return `${quantity.liters.toFixed(1)} L`;
    case 'temperature':
      return `${quantity.celsius.toFixed(1)}°C`;
    case 'mass':
      return `${quantity.grams.toFixed(2)} g`;
    case 'coverage':
      return `${quantity.percent.toFixed(1)} %`;
  }
};

/** A log line as its reader reads it, every quantity rendered by `format`. */
export function logText(
  { message, quantities }: LogText,
  format: QuantityFormat = metricQuantity
): string {
  if (!quantities) return message;
  return message.replace(/\{(\d+)\}/g, (_, index: string) => format(quantities[Number(index)]));
}

/**
 * Creates a log entry with the current tick from state.
 */
export function createLog(
  tick: number,
  source: string,
  severity: LogSeverity,
  text: string | LogText,
  event?: Happening | Death | Alteration | FaultTold,
  count?: number
): LogEntry {
  return {
    tick,
    source,
    severity,
    ...(typeof text === 'string' ? { message: text } : text),
    ...(typeof event === 'string' ? { event } : event),
    ...(count !== undefined ? { count } : {}),
  };
}
