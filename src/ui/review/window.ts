/**
 * Window scoping for the review layer. One tick range drives the tracks, the
 * playhead's domain and the transcript together, so "24h" means the same
 * last-24-ticks span everywhere. `run` is the whole history buffer, which is a
 * trailing span too — the buffer drops what falls off the back, so it is
 * never "the whole run".
 */

import type { LogEntry } from '../../simulation/index.js';
import { lastSamples, type History } from '../../keeper/index.js';
import { RUN_HISTORY_CAP } from '../run/index.js';
import { TICKS_PER_DAY } from '../utils/clock.js';

export type ReviewWindow = 'run' | '24h' | '7d';

export const REVIEW_WINDOWS: readonly ReviewWindow[] = ['run', '24h', '7d'];

/** Trailing tick span for the bounded windows (hourly ticks). */
export const WINDOW_TICKS: Record<Exclude<ReviewWindow, 'run'>, number> = {
  '24h': 24,
  '7d': 168,
};

/**
 * The options in prose. The widest one is read off the buffer cap rather than
 * named, so it cannot promise a span the buffer has already dropped.
 */
export const WINDOW_LABEL: Record<ReviewWindow, string> = {
  run: `${RUN_HISTORY_CAP / TICKS_PER_DAY}d`,
  '24h': '24h',
  '7d': '7d',
};

export interface TickRange {
  minTick: number;
  maxTick: number;
}

/** The samples kept for the window: the whole buffer, or its trailing N ticks. */
export function sliceHistory(history: History, window: ReviewWindow): History {
  if (window === 'run') return history;
  return lastSamples(history, WINDOW_TICKS[window]);
}

/** The [minTick, maxTick] the window spans, or null when there's no history. */
export function windowRange({ ticks }: History, window: ReviewWindow): TickRange | null {
  if (ticks.length === 0) return null;
  const first = window === 'run' ? 0 : Math.max(0, ticks.length - WINDOW_TICKS[window]);
  return { minTick: ticks[first], maxTick: ticks[ticks.length - 1] };
}

/** Log lines whose tick falls in the window; unscoped when there's no range. */
export function sliceLogs(logs: LogEntry[], range: TickRange | null): LogEntry[] {
  if (!range) return logs;
  return logs.filter((log) => log.tick >= range.minTick && log.tick <= range.maxTick);
}
