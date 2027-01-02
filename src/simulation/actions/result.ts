import type { SimulationState } from '../tank/state.js';
import { unmoved, type Acted, type Landed } from '../tank/effects.js';
import { createLog, type Alteration, type LogEntry, type LogText } from '../tank/logging.js';
import type { Handled } from './types.js';

/** An act as the log tells it, under the keeper who did it. */
export const userLine = ({ tick }: SimulationState, text: string | LogText, event?: 'fed' | 'fry-sold' | Alteration, count?: number): LogEntry =>
  createLog(tick, 'user', 'info', text, event, count);

/** An act done: what it moved, and its `logs` after any it has told already. */
export const done = (acted: Landed & Partial<Acted>, message: string, logs: readonly LogEntry[] = []): Handled => ({
  ...acted,
  message,
  logs: [...(acted.logs ?? []), ...logs],
  outcome: 'done',
});
export const idle = (state: SimulationState, message: string): Handled => ({ ...unmoved(state), message, outcome: 'idle' });
export const refused = (state: SimulationState, message: string): Handled => ({ ...unmoved(state), message, outcome: 'refused' });
