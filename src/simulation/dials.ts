/**
 * Everything on a tank that can be set, and what each setting takes: a new tank
 * is fitted and an old one turned by the same dials.
 */

import type { Environment, Equipment, LidType } from './state.js';
import { celsius, type LogQuantity } from './core/logging.js';
import { isValidSchedule, type DailySchedule } from './core/schedule.js';
import { BUBBLE_RATE_OPTIONS } from './equipment/co2-generator.js';
import { DOSE_AMOUNT_OPTIONS } from './equipment/auto-doser.js';
import { FILTER_TYPES } from './equipment/filter.js';
import { MAX_FEED_G, MIN_FEED_G } from './equipment/auto-feeder.js';
import { HEATER_TARGETS } from './equipment/heater.js';
import { MAX_LIGHT_PAR } from './equipment/light.js';
import { POWERHEAD_FLOW_RATES } from './equipment/powerhead.js';
import { STOCKS, type KeptIn } from './resources/index.js';
import { LID_TRANSMISSION } from './systems/evaporation.js';
import { ROOM_DAILY_SWING } from './systems/temperature-drift.js';

/** Everything fitted to a tank that has settings of its own. The bed and the hardscape are built instead. */
export type DeviceId = Exclude<keyof Equipment, 'substrate' | 'hardscape'>;

/** What the engine keeps on a device as it runs. */
type KeptByEngine = 'isOn' | 'dosedToday' | 'outUntil' | keyof KeptIn<'filter'>;

/** What a keeper can set on each device. */
export type DeviceSettings = { [D in DeviceId]: Omit<Equipment[D], KeptByEngine> };

export type RoomSettings = Pick<Environment, 'roomTemperature' | 'roomCo2' | 'roomHumidity'>;
export type TapSettings = Pick<Environment, 'tapWaterTemperature' | 'tapKh' | 'tapGh'>;

const { min: COLDEST, max: HOTTEST } = STOCKS.temperature.bounds;

/** What a room and a tap can be: no warmer and no colder than water can be held at, a room at any hour of its day. */
export const ENVIRONMENT_BOUNDS: Record<keyof Environment, readonly [min: number, max: number]> = {
  roomTemperature: [COLDEST + ROOM_DAILY_SWING, HOTTEST - ROOM_DAILY_SWING],
  roomCo2: [0, 1e6],
  roomHumidity: [0, 100],
  tapWaterTemperature: [COLDEST, HOTTEST],
  tapKh: [0, Infinity],
  tapGh: [0, Infinity],
};

/** One thing that can be set: what the log calls it, what it takes, and how its values read. */
export interface Dial<T> {
  name: string;
  takes: (value: T) => boolean;
  needs: string;
  reads: (value: T) => string | LogQuantity;
  /** The value as the tank keeps it, where more may come with it. */
  keeps?: (value: T) => T;
}

export type Dials<S> = { [K in keyof S]-?: Dial<S[K]> };

/** A figure held between two, both taken. */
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

/** What water can stand at. */
export const WATER_TEMPERATURE = within('temperature', '°C', [COLDEST, HOTTEST], celsius);

const oneOf = <T extends string | number>(name: string, options: readonly T[], unit = ''): Dial<T> => ({
  name,
  takes: (value) => options.includes(value),
  needs: `one of ${options.join(', ')}`,
  reads: (value) => `${value}${unit}`,
});

export const power: Dial<boolean> = {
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

/** What each device takes. */
export const DEVICES: { [D in DeviceId]: Dials<DeviceSettings[D]> } = {
  heater: { enabled: power, targetTemperature: within('target', '°C', HEATER_TARGETS, celsius), wattage: within('wattage', 'W', [0, Infinity]) },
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

export const ROOM: Dials<RoomSettings> = {
  roomTemperature: within('temperature', '°C', ENVIRONMENT_BOUNDS.roomTemperature, celsius),
  roomCo2: within('CO2', 'ppm', ENVIRONMENT_BOUNDS.roomCo2),
  roomHumidity: within('humidity', '%', ENVIRONMENT_BOUNDS.roomHumidity),
};

export const TAP: Dials<TapSettings> = {
  tapWaterTemperature: within('temperature', '°C', ENVIRONMENT_BOUNDS.tapWaterTemperature, celsius),
  tapKh: within('KH', 'dKH', ENVIRONMENT_BOUNDS.tapKh),
  tapGh: within('GH', 'dGH', ENVIRONMENT_BOUNDS.tapGh),
};
