/**
 * What a keeper sets rather than does: the devices on the tank, the room it
 * stands in and the tap it is filled from. Each takes the settings that are to
 * change, refuses a value its device or its world could not have, and logs what
 * went from what to what.
 */

import { produce } from 'immer';
import type { LidType, SimulationState } from '../state.js';
import { celsius, createLog, logText, measured, type LogQuantity, type LogText } from '../core/logging.js';
import { isValidSchedule, type DailySchedule } from '../core/schedule.js';
import {
  BUBBLE_RATE_OPTIONS,
  DOSE_AMOUNT_OPTIONS,
  FILTER_TYPES,
  MAX_FEED_G,
  MAX_LIGHT_PAR,
  MIN_FEED_G,
  POWERHEAD_FLOW_RATES,
  swapFilter,
} from '../equipment/index.js';
import { LID_TRANSMISSION } from '../systems/evaporation.js';
import type {
  ActionResult,
  DeviceId,
  DeviceSettings,
  RoomSettings,
  SetDeviceAction,
  SetRoomAction,
  SetTapAction,
  TapSettings,
} from './types.js';

/** One thing that can be set: what the log calls it, what it takes, and how its values read. Two values that read alike are one. */
interface Dial<T> {
  name: string;
  takes: (value: T) => boolean;
  needs: string;
  reads: (value: T) => string | LogQuantity;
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

/** °C water stays water between. */
const LIQUID = [0, 100] as const;
const degrees = (name: string): Dial<number> => within(name, '°C', LIQUID, celsius);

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
};

const ends = (steps: readonly number[]): readonly [number, number] => [Math.min(...steps), Math.max(...steps)];

const DEVICES: { [D in DeviceId]: { name: string; dials: Dials<DeviceSettings[D]> } } = {
  heater: { name: 'heater', dials: { enabled: power, targetTemperature: degrees('target'), wattage: within('wattage', 'W', [0, Infinity]) } },
  lid: { name: 'lid', dials: { type: oneOf('type', Object.keys(LID_TRANSMISSION) as LidType[]) } },
  ato: { name: 'auto top-off', dials: { enabled: power } },
  filter: { name: 'filter', dials: { enabled: power, type: oneOf('type', FILTER_TYPES) } },
  powerhead: { name: 'powerhead', dials: { enabled: power, flowRateGPH: oneOf('flow', POWERHEAD_FLOW_RATES, ' GPH') } },
  light: { name: 'light', dials: { enabled: power, par: within('output', 'PAR', [0, MAX_LIGHT_PAR]), schedule } },
  co2Generator: { name: 'CO2 generator', dials: { enabled: power, bubbleRate: within('rate', 'bubbles/s', ends(BUBBLE_RATE_OPTIONS)), schedule } },
  airPump: { name: 'air pump', dials: { enabled: power } },
  autoDoser: { name: 'auto doser', dials: { enabled: power, doseAmountMl: within('dose', 'ml', ends(DOSE_AMOUNT_OPTIONS)), startHour: hour } },
  autoFeeder: { name: 'auto feeder', dials: { enabled: power, amount: within('ration', 'g', [MIN_FEED_G, MAX_FEED_G]), startHour: hour } },
};

const ROOM: Dials<RoomSettings> = {
  roomTemperature: degrees('temperature'),
  roomCo2: within('CO2', 'ppm', [0, 1e6]),
  roomHumidity: within('humidity', '%', [0, 100]),
};

const TAP: Dials<TapSettings> = {
  tapWaterTemperature: degrees('temperature'),
  tapKh: within('KH', 'dKH', [0, Infinity]),
  tapGh: within('GH', 'dGH', [0, Infinity]),
};

/** What asking for these settings comes to: those that move and the line that says so, or why none does. */
function turn(name: string, dials: object, was: object, to: object): { moved: object; text: LogText } | string {
  const [known, before] = [dials as Record<string, Dial<unknown>>, was as Record<string, unknown>];
  const moved: Record<string, unknown> = {};
  let lead = `Set the ${name}`;
  let told: LogText | null = null;
  for (const [key, value] of Object.entries(to)) {
    if (value === undefined) continue;
    if (!Object.hasOwn(known, key)) return `The ${name} has no ${key} to set`;
    const dial = known[key]!;
    const [from, next] = [dial.reads(before[key]), dial.reads(value)];
    if (JSON.stringify(from) === JSON.stringify(next)) continue;
    if (!dial.takes(value)) return `The ${name}'s ${dial.name} is ${dial.needs}`;
    moved[key] = value;
    if (dial === power) lead = `Switched the ${name} ${next}`;
    else {
      const change = measured`${dial.name} ${from} → ${next}`;
      told = told ? measured`${told}, ${change}` : change;
    }
  }
  if (Object.keys(moved).length === 0) return `The ${name} is set so already`;
  return { moved, text: told ? measured`${lead}: ${told}` : { message: lead } };
}

/** The tank with what moved written into `place`, and the line that says so on its log. */
function written(state: SimulationState, { moved, text }: { moved: object; text: LogText }, place: (draft: SimulationState) => object): ActionResult {
  return {
    state: produce(state, (draft) => {
      Object.assign(place(draft), moved);
      draft.logs.push(createLog(draft.tick, 'user', 'info', text));
    }),
    message: logText(text),
  };
}

/** A filter of another type is another filter, which comes with fresh media. */
export function setDevice(state: SimulationState, { device, settings }: SetDeviceAction): ActionResult {
  if (!Object.hasOwn(DEVICES, device)) return { state, message: `No such device: one of ${Object.keys(DEVICES).join(', ')}` };
  const { name, dials } = DEVICES[device];
  const turned = turn(name, dials, state.equipment[device], settings);
  if (typeof turned === 'string') return { state, message: turned };
  const fitted = device === 'filter' ? swapFilter(state, settings.type ?? state.equipment.filter.type) : state;
  return written(fitted, turned, ({ equipment }) => equipment[device]);
}

export function setRoom(state: SimulationState, { settings }: SetRoomAction): ActionResult {
  const turned = turn('room', ROOM, state.environment, settings);
  return typeof turned === 'string' ? { state, message: turned } : written(state, turned, ({ environment }) => environment);
}

export function setTap(state: SimulationState, { settings }: SetTapAction): ActionResult {
  const turned = turn('tap', TAP, state.environment, settings);
  return typeof turned === 'string' ? { state, message: turned } : written(state, turned, ({ environment }) => environment);
}
