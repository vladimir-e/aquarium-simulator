import { describe, expect, it } from 'vitest';
import { produce } from 'immer';
import { applyAction } from './index.js';
import type { Action } from './types.js';
import { createSimulation } from '../create-simulation.js';
import type { DeviceId } from '../tank/fittings.js';
import type { SimulationState } from '../tank/state.js';
import { STOCKS } from '../tank/resources/index.js';
import { logText, type LogEntry } from '../tank/logging.js';
import { BUBBLE_RATE_OPTIONS } from '../equipment/co2-generator.js';
import { DOSE_AMOUNT_OPTIONS } from '../equipment/auto-doser.js';
import { MAX_FEED_G, MIN_FEED_G } from '../equipment/auto-feeder.js';
import { MAX_LIGHT_PAR } from '../equipment/light.js';
import { tankConditions } from '../hour/conditions.js';
import { ROOM_DAILY_SWING } from '../water/temperature-drift.js';

const tank = createSimulation(
  {
    tankCapacity: 100,
    filter: { enabled: true, type: 'hob' },
    light: { enabled: true, par: 50, schedule: { startHour: 0, duration: 24 } },
  },
  1
);

const device = (device: string, settings: unknown): Action => ({ type: 'setDevice', device: device as DeviceId, settings }) as Action;

const last = ({ logs }: SimulationState): LogEntry => logs.at(-1)!;

describe('a setting', () => {
  it('moves alone, and logs what went from what to what, as its message says', () => {
    const { state, message } = applyAction(tank, { type: 'setDevice', device: 'heater', settings: { targetTemperature: 27, wattage: 200 } });
    expect(state.equipment).toEqual({ ...tank.equipment, heater: { ...tank.equipment.heater, targetTemperature: 27, wattage: 200 } });
    expect(state.logs).toHaveLength(tank.logs.length + 1);
    const { targetTemperature, wattage } = tank.equipment.heater;
    expect(last(state)).toMatchObject({
      tick: tank.tick,
      source: 'user',
      severity: 'info',
      event: 'device-set',
      device: 'heater',
      changes: [
        { setting: 'targetTemperature', from: targetTemperature, to: 27 },
        { setting: 'wattage', from: wattage, to: 200 },
      ],
    });
    expect(message).toBe(logText(last(state)));
  });

  it('says a device went on or off, and what changed with it', () => {
    const still = applyAction(tank, { type: 'setDevice', device: 'filter', settings: { enabled: false } }).state;
    expect(last(still)).toMatchObject({ event: 'device-set', device: 'filter', changes: [{ setting: 'enabled', from: true, to: false }] });
    const pumped = applyAction(tank, { type: 'setDevice', device: 'powerhead', settings: { enabled: true, flowRateGPH: 600 } }).state;
    expect(last(pumped)).toMatchObject({
      event: 'device-set',
      device: 'powerhead',
      changes: [{ setting: 'enabled', from: false, to: true }, { setting: 'flowRateGPH', from: tank.equipment.powerhead.flowRateGPH, to: 600 }],
    });
  });

  it('of the room and the tap leaves the other alone', () => {
    const room = applyAction(tank, { type: 'setRoom', settings: { roomTemperature: 15, roomHumidity: 30 } }).state;
    expect(room.environment).toEqual({ ...tank.environment, roomTemperature: 15, roomHumidity: 30 });
    const { roomTemperature, roomHumidity, tapKh } = tank.environment;
    expect(last(room)).toMatchObject({
      event: 'room-set',
      changes: [{ setting: 'roomTemperature', from: roomTemperature, to: 15 }, { setting: 'roomHumidity', from: roomHumidity, to: 30 }],
    });
    const tap = applyAction(tank, { type: 'setTap', settings: { tapKh: 9 } }).state;
    expect(tap.environment).toEqual({ ...tank.environment, tapKh: 9 });
    expect(last(tap)).toMatchObject({ event: 'tap-set', changes: [{ setting: 'tapKh', from: tapKh, to: 9 }] });
  });

  it('that stands so already changes and logs nothing', () => {
    const { light, heater } = tank.equipment;
    const idle: Action[] = [
      { type: 'setDevice', device: 'light', settings: { ...light, schedule: { duration: 24, startHour: 0 } } },
      { type: 'setDevice', device: 'heater', settings: { wattage: heater.wattage, targetTemperature: undefined } },
      { type: 'setDevice', device: 'filter', settings: {} },
      { type: 'setRoom', settings: { roomCo2: tank.environment.roomCo2 } },
      { type: 'setTap', settings: {} },
    ];
    for (const action of idle) expect(applyAction(tank, action)).toMatchObject({ state: tank, outcome: 'idle' });
  });

  it('no device, room or tap could have is refused, whatever comes with it', () => {
    const nonsense: Action[] = [
      device('skimmer', { enabled: true }),
      device('substrate', { type: 'sand' }),
      device('heater', { targetTemperature: 27, par: 50 }),
      device('heater', { targetTemperature: 27, isOn: true }),
      device('filter', { enabled: false, debris: {} }),
      device('heater', undefined),
      device('heater', null),
      { type: 'setRoom' } as Action,
      { type: 'setTap' } as Action,
      device('heater', { targetTemperature: 27, wattage: -1 }),
      device('heater', { targetTemperature: NaN }),
      ...['off', 'on', 'TRUE', 1, 0, null].map((enabled) => device('heater', { enabled })),
      device('lid', { type: 'velvet' }),
      device('filter', { type: 'bucket' }),
      device('powerhead', { flowRateGPH: 500 }),
      device('light', { par: Infinity }),
      device('light', { schedule: null }),
      device('light', { schedule: {} }),
      device('light', { schedule: { startHour: 9, duration: '8' } }),
      device('light', { schedule: { startHour: '9', duration: 8 } }),
      device('co2Generator', { schedule: { startHour: 8, duration: 0 } }),
      device('co2Generator', { bubbleRate: -1 }),
      device('autoDoser', { startHour: 7.5 }),
      device('autoFeeder', { amount: -0.1 }),
      { type: 'setRoom', settings: { roomHumidity: 101 } },
      { type: 'setTap', settings: { tapGh: -1 } },
    ];
    for (const action of nonsense) {
      const { state, outcome, message } = applyAction(tank, action);
      expect(state, JSON.stringify(action)).toBe(tank);
      expect(outcome, JSON.stringify(action)).toBe('refused');
      expect(message.length).toBeGreaterThan(0);
    }
  });

  const hours = [0, 23, 1] as const;
  const { min, max } = STOCKS.temperature.bounds;
  const water = [min, max, 0.01] as const;
  const runs = (name: string) => (startHour: number): Action => device(name, { schedule: { startHour, duration: 8 } });
  const lasts = (name: string) => (duration: number): Action => device(name, { schedule: { startHour: 8, duration } });
  const ends = (steps: readonly number[]): [number, number, number] => [Math.min(...steps), Math.max(...steps), 0.01];
  it.each<[string, (value: number) => Action, readonly [low: number, high: number, over: number]]>([
    ['the heater’s target', (targetTemperature): Action => device('heater', { targetTemperature }), water],
    ['the heater’s wattage', (wattage): Action => device('heater', { wattage }), [0, Number.MAX_VALUE, 0.01]],
    ['the lamp’s output', (par): Action => device('light', { par }), [0, MAX_LIGHT_PAR, 0.01]],
    ['the lamp’s start', runs('light'), hours],
    ['the lamp’s hours', lasts('light'), [0.01, 24, 0.01]],
    ['the CO2’s rate', (bubbleRate): Action => device('co2Generator', { bubbleRate }), ends(BUBBLE_RATE_OPTIONS)],
    ['the CO2’s start', runs('co2Generator'), hours],
    ['the CO2’s hours', lasts('co2Generator'), [0.01, 24, 0.01]],
    ['the doser’s dose', (doseAmountMl): Action => device('autoDoser', { doseAmountMl }), ends(DOSE_AMOUNT_OPTIONS)],
    ['the doser’s hour', (startHour): Action => device('autoDoser', { startHour }), hours],
    ['the feeder’s ration', (amount): Action => device('autoFeeder', { amount }), [MIN_FEED_G, MAX_FEED_G, 0.01]],
    ['the feeder’s hour', (startHour): Action => device('autoFeeder', { startHour }), hours],
    ['the room’s temperature', (roomTemperature): Action => ({ type: 'setRoom', settings: { roomTemperature } }), [water[0] + ROOM_DAILY_SWING, water[1] - ROOM_DAILY_SWING, 0.01]],
    ['the room’s CO2', (roomCo2): Action => ({ type: 'setRoom', settings: { roomCo2 } }), [0, 1e6, 0.01]],
    ['the room’s humidity', (roomHumidity): Action => ({ type: 'setRoom', settings: { roomHumidity } }), [0, 100, 0.01]],
    ['the tap’s temperature', (tapWaterTemperature): Action => ({ type: 'setTap', settings: { tapWaterTemperature } }), water],
    ['the tap’s KH', (tapKh): Action => ({ type: 'setTap', settings: { tapKh } }), [0, Number.MAX_VALUE, 0.01]],
    ['the tap’s GH', (tapGh): Action => ({ type: 'setTap', settings: { tapGh } }), [0, Number.MAX_VALUE, 0.01]],
  ])('%s goes to its edges and no further', (_, set, [low, high, over]) => {
    const isRefused = (value: number): boolean => applyAction(tank, set(value)).outcome === 'refused';
    const past = high === Number.MAX_VALUE ? Infinity : high + over;
    expect([low, high].map(isRefused)).toEqual([false, false]);
    expect([low - over, past].map(isRefused)).toEqual([true, true]);
  });

  it('keeps of a schedule only its start and its hours', () => {
    const { state } = applyAction(tank, device('light', { schedule: { startHour: 9, duration: 8, dimmed: true } }));
    expect(state.equipment.light.schedule).toEqual({ startHour: 9, duration: 8 });
    expect(last(state)).toMatchObject({ changes: [{ to: { startHour: 9, duration: 8 } }] });
    expect(applyAction(state, device('light', { schedule: { dimmed: true, duration: 8, startHour: 9 } })).outcome).toBe('idle');
  });
});

describe('the conditions after a setting', () => {
  it('are those of the tank as it is then set', () => {
    const still = applyAction(tank, { type: 'setDevice', device: 'filter', settings: { enabled: false } }).state;
    expect([tankConditions(tank).flow > 0, tankConditions(still).flow]).toEqual([true, 0]);
    const bright = applyAction(tank, { type: 'setDevice', device: 'light', settings: { par: 100 } }).state;
    expect(tankConditions(bright).light.floor.par).toBeCloseTo(2 * tankConditions(tank).light.floor.par, 10);
    const airy = applyAction(tank, { type: 'setDevice', device: 'airPump', settings: { enabled: true } }).state;
    expect(tankConditions(airy).airFlow).toBeGreaterThan(tankConditions(tank).airFlow);
  });
});

it('a filter of another type comes with fresh media, and one only switched off keeps its own', () => {
  const colonised = produce(tank, (draft) => {
    draft.resources.mediaNob = 100;
  });
  const set = (settings: { enabled?: boolean; type?: 'canister' }): number => applyAction(colonised, { type: 'setDevice', device: 'filter', settings }).state.resources.mediaNob;
  expect([set({ enabled: false }), set({ type: 'canister' })]).toEqual([100, 0]);
});
