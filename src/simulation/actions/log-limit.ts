/** How much of its log a tank keeps. */

import { produce } from 'immer';
import { unmoved } from '../tank/effects.js';
import type { SimulationState } from '../tank/state.js';
import { done, idle, refused, userLine } from './result.js';
import type { Handled, SetLogLimitAction } from './types.js';

const spoken = (limit: number | null): string => (limit === null ? 'every line' : `its last ${limit} lines`);

/** A lower limit cuts the log at once; a higher one keeps more of what is written from here on. */
export function setLogLimit(state: SimulationState, { limit }: SetLogLimitAction): Handled {
  if (limit !== null && (!Number.isSafeInteger(limit) || limit < 0)) return refused(state, 'A log keeps a whole number of lines, 0 or more, or null for every one');
  const { logLimit } = state;
  if (limit === logLimit) return idle(state, `The log keeps ${spoken(limit)} already`);
  const message = `Set the log to keep ${spoken(limit)}`;
  return done(
    unmoved(produce(state, (draft) => void (draft.logLimit = limit))),
    message,
    [userLine(state, message, { event: 'log-limit-set', from: logLimit, to: limit })]
  );
}
