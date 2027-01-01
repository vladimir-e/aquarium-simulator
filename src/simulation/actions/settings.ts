/**
 * What a keeper sets rather than does: the devices on the tank, the room it
 * stands in and the tap it is filled from. Each takes the settings that are to
 * change, refuses a value its device or its world could not have, and logs what
 * went from what to what.
 */

import { produce } from 'immer';
import { ENVIRONMENT_BOUNDS } from '../create-simulation.js';
import type { LidType, SimulationState } from '../state.js';
import { unmoved, type Acted } from '../core/acts.js';
import { celsius, createLog, logText, measured, type LogQuantity, type LogText } from '../core/logging.js';
import { isValidSchedule, type DailySchedule } from '../core/schedule.js';
import { BUBBLE_RATE_OPTIONS } from '../equipment/co2-generator.js';
import { DOSE_AMOUNT_OPTIONS } from '../equipment/auto-doser.js';
import { FILTER_TYPES } from '../equipment/filter.js';
import { MAX_FEED_G, MIN_FEED_G } from '../equipment/auto-feeder.js';
import { MAX_LIGHT_PAR } from '../equipment/light.js';
import { POWERHEAD_FLOW_RATES } from '../equipment/powerhead.js';
import { swapFilter } from '../equipment/refit.js';
import { POWERED_NAMES } from '../equipment/power.js';
import { LID_TRANSMISSION } from '../systems/evaporation.js';
import { done, idle, refused } from './result.js';
import type {
  ActionResult,
  Alteration,
  DeviceId,
  DeviceSet,
  DeviceSettings,
  RoomSettings,
  SetDeviceAction,
  SetRoomAction,
  SetTapAction,
  TapSettings,
} from './types.js';

/** One thing that can be set: what the log calls it, what it takes, and how its values read. */
interface Dial<T> {
  name: string;
  takes: (value: T) => boolean;
  needs: string;
  reads: (value: T) => string | LogQuantity;
  /** The value as the tank keeps it, where more may come with it. */
  keeps?: (value: T) => T;
}

type Dials<S> = { [K in keyof S]-?: Dial<S[K]> };

const within = (
  name: string,
  unit: string,
  [low, high]: readonly [number, number],
  reads = (value: number): string | LogQuantity => `${value} ${unit}`
): Dial<number> => ({
  name,
  takes: (value) => Number.isFinite(value) && value >= low && value <= high,
  needs: high === Infinity ? `${low} ${unit} or more` : `${low} to ${high} ${unit}`,
  reads,
});

const oneOf = <T extends string | number>(name: string, options: readonly T[], unit = ''): Dial<T> => ({
  name,
  takes: (value) => options.includes(value),
  needs: `one of ${options.join(', ')}`,
  reads: (value) => `${value}${unit}`,
});

const power: Dial<boolean> = {
  name: 'power',
  takes: (value) => typeof value === 'boolean',
  needs: 'on or off',
  reads: (value) => (value ? 'on' : 'off'),
};

const hour: Dial<number> = {
  name: 'hour',
  takes: (value) => Number.isInteger(value) && value >= 0 && value <= 23,
  needs: 'a whole hour from 0 to 23',
  reads: (value) => `${value}:00`,
};

const schedule: Dial<DailySchedule> = {
  name: 'schedule',
  takes: isValidSchedule,
  needs: 'a whole start hour from 0 to 23, and above 0 and up to 24 hours',
  reads: ({ startHour, duration }) => `${startHour}:00 for ${duration} h`,
  keeps: ({ startHour, duration }) => ({ startHour, duration }),
};

const ends = (steps: readonly number[]): readonly [number, number] => [Math.min(...steps), Math.max(...steps)];

const DEVICES: { [D in DeviceId]: Dials<DeviceSettings[D]> } = {
  // The target is a setpoint, not water: one past what water can be held at is a heater stuck on.
  heater: { enabled: power, targetTemperature: within('target', '°C', [0, 100], celsius), wattage: within('wattage', 'W', [0, Infinity]) },
  lid: { type: oneOf('type', Object.keys(LID_TRANSMISSION) as LidType[]) },
  ato: { enabled: power },
  filter: { enabled: power, type: oneOf('type', FILTER_TYPES) },
  powerhead: { enabled: power, flowRateGPH: oneOf('flow', POWERHEAD_FLOW_RATES, ' GPH') },
  light: { enabled: power, par: within('output', 'PAR', [0, MAX_LIGHT_PAR]), schedule },
  co2Generator: { enabled: power, bubbleRate: within('rate', 'bubbles/s', ends(BUBBLE_RATE_OPTIONS)), schedule },
  airPump: { enabled: power },
  autoDoser: { enabled: power, doseAmountMl: within('dose', 'ml', ends(DOSE_AMOUNT_OPTIONS)), startHour: hour },
  autoFeeder: { enabled: power, amount: within('ration', 'g', [MIN_FEED_G, MAX_FEED_G]), startHour: hour },
};

const NAMES: Record<DeviceId, string> = { ...POWERED_NAMES, lid: 'lid' };

const ROOM: Dials<RoomSettings> = {
  roomTemperature: within('temperature', '°C', ENVIRONMENT_BOUNDS.roomTemperature, celsius),
  roomCo2: within('CO2', 'ppm', ENVIRONMENT_BOUNDS.roomCo2),
  roomHumidity: within('humidity', '%', ENVIRONMENT_BOUNDS.roomHumidity),
};

const TAP: Dials<TapSettings> = {
  tapWaterTemperature: within('temperature', '°C', ENVIRONMENT_BOUNDS.tapWaterTemperature, celsius),
  tapKh: within('KH', 'dKH', ENVIRONMENT_BOUNDS.tapKh),
  tapGh: within('GH', 'dGH', ENVIRONMENT_BOUNDS.tapGh),
};

/** Settings that move, each from what to what, and the line that says so. */
interface Turn {
  changes: { setting: string; from: unknown; to: unknown }[];
  text: LogText;
}

/** What asking for these settings comes to, or the tank as it was and why. */
function turn(state: SimulationState, name: string, dials: object, was: object, to: unknown): Turn | ActionResult {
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
function written({ state, transfers }: Acted, { changes, text }: Turn, altered: Alteration, place: (draft: SimulationState) => object): ActionResult {
  return done(
    {
      transfers,
      state: produce(state, (draft) => {
        Object.assign(place(draft), Object.fromEntries(changes.map(({ setting, to }) => [setting, to])));
        draft.logs.push(createLog(draft.tick, 'user', 'info', text, altered));
      }),
    },
    logText(text)
  );
}

/** A filter of another type is another filter, which comes with fresh media. */
export function setDevice(state: SimulationState, { device, settings }: SetDeviceAction): ActionResult {
  if (!Object.hasOwn(DEVICES, device)) return refused(state, `No such device: one of ${Object.keys(DEVICES).join(', ')}`);
  const turned = turn(state, NAMES[device], DEVICES[device], state.equipment[device], settings);
  if ('outcome' in turned) return turned;
  const fitted = device === 'filter' ? swapFilter(state, settings.type ?? state.equipment.filter.type) : unmoved(state);
  const altered = { event: 'device-set', device, changes: turned.changes } as DeviceSet;
  return written(fitted, turned, altered, ({ equipment }) => equipment[device]);
}

function setAround(state: SimulationState, event: 'room-set' | 'tap-set', turned: Turn | ActionResult): ActionResult {
  if ('outcome' in turned) return turned;
  return written(unmoved(state), turned, { event, changes: turned.changes } as Alteration, ({ environment }) => environment);
}

export const setRoom = (state: SimulationState, { settings }: SetRoomAction): ActionResult =>
  setAround(state, 'room-set', turn(state, 'room', ROOM, state.environment, settings));

export const setTap = (state: SimulationState, { settings }: SetTapAction): ActionResult =>
  setAround(state, 'tap-set', turn(state, 'tap', TAP, state.environment, settings));
