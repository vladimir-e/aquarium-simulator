import type { SimulationState } from '../state.js';
import { unmoved, type Landed } from '../core/effects.js';
import { createLog, type LogEntry, type LogText } from '../core/logging.js';
import type { Alteration, Handled } from './types.js';

/** An act as the log tells it, under the keeper who did it. */
export const userLine = ({ tick }: SimulationState, text: string | LogText, event?: 'fed' | 'fry-sold' | Alteration, count?: number): LogEntry =>
  createLog(tick, 'user', 'info', text, event, count);

export const done = (acted: Landed, message: string, logs: readonly LogEntry[]): Handled => ({ ...acted, message, logs, outcome: 'done' });
export const idle = (state: SimulationState, message: string): Handled => ({ ...unmoved(state), message, outcome: 'idle' });
export const refused = (state: SimulationState, message: string): Handled => ({ ...unmoved(state), message, outcome: 'refused' });
