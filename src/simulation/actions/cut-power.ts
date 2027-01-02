import { produce } from 'immer';
import { unmoved } from '../core/effects.js';
import { createLog } from '../core/logging.js';
import { POWERED_NAMES, restorePower, saysRestored } from '../equipment/power.js';
import type { SimulationState } from '../state.js';
import { done, idle, refused } from './result.js';
import type { ActionResult, CutPowerAction } from './types.js';

/**
 * A device out for so many hours from now, its settings as they were. One out
 * already stays so until the later of the two ends, and no hours at all gives
 * its power back.
 */
export function cutPower(state: SimulationState, { device, hours }: CutPowerAction): ActionResult {
  if (!Object.hasOwn(POWERED_NAMES, device)) return refused(state, `No such device to cut the power of: one of ${Object.keys(POWERED_NAMES).join(', ')}`);
  const name = POWERED_NAMES[device];
  if (!Number.isInteger(hours) || hours < 0) return refused(state, `The ${name} loses power for whole hours, 0 or more`);
  const { enabled, outUntil } = state.equipment[device];
  if (hours === 0) {
    if (outUntil === undefined) return idle(state, `The ${name}'s power is not cut`);
    return done(unmoved(produce(state, (draft) => restorePower(draft, device, 'user'))), saysRestored(state, device));
  }
  if (!enabled) return refused(state, `The ${name} is switched off already`);
  const until = state.tick + hours;
  if (outUntil !== undefined && outUntil >= until) return idle(state, `The ${name} is out for as long already`);

  const message = `The ${name} loses power for ${hours} h`;
  return done(
    unmoved(produce(state, (draft) => {
      draft.equipment[device].outUntil = until;
      draft.logs.push(createLog(draft.tick, 'user', 'info', message, { event: 'power-cut', device, until }));
    })),
    message
  );
}
