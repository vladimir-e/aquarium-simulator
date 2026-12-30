/**
 * Log categorisation for History's filter chips and the alert language the
 * axis marks speak. Both are derived from the engine's
 * own `source` / `severity` / `event` fields — nothing here re-tags the log, it
 * only buckets what the simulation already emitted.
 */

import type { LogEntry } from '../../simulation/index.js';
import { isAlert } from '../../keeper/index.js';

/** Bucket a log line belongs to; `sim` is the catch-all for engine chatter. */
export type LogCategory = 'cycle' | 'user' | 'life' | 'sim';

/** Filter chips over the transcript. `all` passes everything; `sim` has no chip. */
export type LogFilter = 'all' | 'cycle' | 'user' | 'life';

export const LOG_FILTERS: readonly LogFilter[] = ['all', 'cycle', 'user', 'life'];

/** Bracketed tag shown on each line (`[cycle]`, `[user]`, `[life]`, `[sim]`). */
export const CATEGORY_LABEL: Record<LogCategory, string> = {
  cycle: 'cycle',
  user: 'user',
  life: 'life',
  sim: 'sim',
};

const CHEMISTRY_SOURCES = new Set(['nitrogen-cycle', 'gas-exchange', 'algae', 'evaporation']);
const USER_SOURCES = new Set(['user', 'equipment', 'scrub']);

/** Whether a line is the keeper's hand on the tank or its gear. */
export const isByHand = ({ source }: LogEntry): boolean => USER_SOURCES.has(source);

/** The events that are something the keeper did, not a moment in a life. */
const CHORE_EVENTS = new Set<LogEntry['event']>(['water-changed', 'fed']);

/**
 * A lifecycle discriminator wins over source: every `event` entry but a chore's
 * is a life moment (birth, hatch, offshoot, death, sale). Otherwise chemistry sources are
 * the cycle, user/equipment/scrub are player actions, and the rest is engine
 * `sim` chatter.
 */
export function categorizeLog(log: LogEntry): LogCategory {
  if (log.event && !CHORE_EVENTS.has(log.event)) return 'life';
  if (CHEMISTRY_SOURCES.has(log.source)) return 'cycle';
  if (isByHand(log)) return 'user';
  return 'sim';
}

/** The lines in the chip's bucket. */
export function filterLogs(logs: LogEntry[], filter: LogFilter): LogEntry[] {
  return logs.filter((log) => filter === 'all' || categorizeLog(log) === filter);
}

/** The chemistry / life thing an alert points at, for its short chip label. */
export type AlertKind =
  | 'ammonia'
  | 'nitrite'
  | 'nitrate'
  | 'co2'
  | 'oxygen'
  | 'algae'
  | 'water';

export const ALERT_LABEL: Record<AlertKind, string> = {
  ammonia: 'NH₃',
  nitrite: 'NO₂',
  nitrate: 'NO₃',
  co2: 'CO₂',
  oxygen: 'O₂',
  algae: 'algae',
  water: 'water',
};

/** Which vital an alert warning is about, keyed on its event then source. */
export function classifyAlert(log: LogEntry): AlertKind | null {
  if (!isAlert(log)) return null;
  const msg = log.message.toLowerCase();
  switch (log.source) {
    case 'nitrogen-cycle':
      if (msg.includes('ammonia')) return 'ammonia';
      if (msg.includes('nitrite')) return 'nitrite';
      if (msg.includes('nitrate')) return 'nitrate';
      return null;
    case 'gas-exchange':
      return msg.includes('oxygen') ? 'oxygen' : 'co2';
    case 'algae':
      return 'algae';
    case 'evaporation':
      return 'water';
    default:
      return null;
  }
}

export interface AlertMark {
  tick: number;
  kind: AlertKind;
}
