/**
 * What a keeper sets rather than does: the devices on the tank, the room it
 * stands in and the tap it is filled from. Each takes the settings that are to
 * change, refuses a value its device or its world could not have, and logs what
 * went from what to what.
 */

import { produce } from 'immer';
import { DEVICES, power, ROOM, TAP, type Dial } from '../dials.js';
import type { SimulationState } from '../state.js';
import { unmoved, type Landed } from '../core/effects.js';
import { createLog, logText, measured, type LogText } from '../core/logging.js';
import { swapFilter } from '../equipment/refit.js';
import { POWERED_NAMES } from '../equipment/power.js';
import { done, idle, refused } from './result.js';
import type { Alteration, DeviceSet, Handled, SetDeviceAction, SetRoomAction, SetTapAction } from './types.js';

const NAMES: Record<keyof typeof DEVICES, string> = { ...POWERED_NAMES, lid: 'lid' };

/** Settings that move, each from what to what, and the line that says so. */
interface Turn {
  changes: { setting: string; from: unknown; to: unknown }[];
  text: LogText;
}

/** What asking for these settings comes to, or the tank as it was and why. */
function turn(state: SimulationState, name: string, dials: object, was: object, to: unknown): Turn | Handled {
  if (typeof to !== 'object' || to === null) return refused(state, `Name the settings of the ${name} to change`);
  const [known, before] = [dials as Record<string, Dial<unknown>>, was as Record<string, unknown>];
  const changes: Turn['changes'] = [];
  let lead = `Set the ${name}`;
  let told: LogText | null = null;
  for (const [key, asked] of Object.entries(to)) {
    if (asked === undefined) continue;
    if (!Object.hasOwn(known, key)) return refused(state, `The ${name} has no ${key} to set`);
    const dial = known[key]!;
    if (!dial.takes(asked)) return refused(state, `The ${name}'s ${dial.name} is ${dial.needs}`);
    const [from, next] = [before[key], asked].map((value) => dial.keeps?.(value) ?? value);
    if (JSON.stringify(from) === JSON.stringify(next)) continue;
    changes.push({ setting: key, from, to: next });
    if (dial === power) lead = `Switched the ${name} ${dial.reads(next)}`;
    else {
      const change = measured`${dial.name} ${dial.reads(from)} → ${dial.reads(next)}`;
      told = told ? measured`${told}, ${change}` : change;
    }
  }
  if (changes.length === 0) return idle(state, `The ${name} is set so already`);
  return { changes, text: told ? measured`${lead}: ${told}` : { message: lead } };
}

/** The tank with what moved written into `place`, and on its log the line that says so. */
function written(acted: Landed, { changes, text }: Turn, altered: Alteration, place: (draft: SimulationState) => object): Handled {
  return done(
    {
      ...acted,
      state: produce(acted.state, (draft) => {
        Object.assign(place(draft), Object.fromEntries(changes.map(({ setting, to }) => [setting, to])));
        draft.logs.push(createLog(draft.tick, 'user', 'info', text, altered));
      }),
    },
    logText(text)
  );
}

/** A filter of another type is another filter, which comes with fresh media. */
export function setDevice(state: SimulationState, { device, settings }: SetDeviceAction): Handled {
  if (!Object.hasOwn(DEVICES, device)) return refused(state, `No such device: one of ${Object.keys(DEVICES).join(', ')}`);
  const turned = turn(state, NAMES[device], DEVICES[device], state.equipment[device], settings);
  if ('outcome' in turned) return turned;
  const fitted = device === 'filter' ? swapFilter(state, settings.type ?? state.equipment.filter.type) : unmoved(state);
  const altered = { event: 'device-set', device, changes: turned.changes } as DeviceSet;
  return written(fitted, turned, altered, ({ equipment }) => equipment[device]);
}

function setAround(state: SimulationState, event: 'room-set' | 'tap-set', turned: Turn | Handled): Handled {
  if ('outcome' in turned) return turned;
  return written(unmoved(state), turned, { event, changes: turned.changes } as Alteration, ({ environment }) => environment);
}

export const setRoom = (state: SimulationState, { settings }: SetRoomAction): Handled =>
  setAround(state, 'room-set', turn(state, 'room', ROOM, state.environment, settings));

export const setTap = (state: SimulationState, { settings }: SetTapAction): Handled =>
  setAround(state, 'tap-set', turn(state, 'tap', TAP, state.environment, settings));
