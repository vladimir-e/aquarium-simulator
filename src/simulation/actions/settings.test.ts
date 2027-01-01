import { describe, expect, it } from 'vitest';
import { produce } from 'immer';
import { applyAction } from './index.js';
import type { Action, DeviceId } from './types.js';
import { createSimulation, type SimulationState } from '../state.js';
import { logText, type LogEntry } from '../core/logging.js';
import { settlePassiveResources } from '../equipment/index.js';

const tank = createSimulation(
  {
    tankCapacity: 100,
    filter: { enabled: true, type: 'hob' },
    light: { enabled: true, par: 50, schedule: { startHour: 0, duration: 24 } },
  },
  1
);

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
    for (const action of idle) expect(applyAction(tank, action).state).toBe(tank);
  });

  it('no device, room or tap could have is refused, whatever comes with it', () => {
    const device = (device: string, settings: object): Action => ({ type: 'setDevice', device: device as DeviceId, settings }) as Action;
    const nonsense: Action[] = [
      device('skimmer', { enabled: true }),
      device('substrate', { type: 'sand' }),
      device('heater', { par: 50 }),
      device('heater', { isOn: true }),
      device('filter', { debris: {} }),
      device('heater', { targetTemperature: 27, wattage: -1 }),
      device('heater', { targetTemperature: NaN }),
      device('heater', { enabled: 'no' }),
      device('lid', { type: 'velvet' }),
      device('filter', { type: 'bucket' }),
      device('powerhead', { flowRateGPH: 500 }),
      device('light', { par: Infinity }),
      device('light', { schedule: { startHour: 24, duration: 8 } }),
      device('co2Generator', { schedule: { startHour: 8, duration: 0 } }),
      device('co2Generator', { bubbleRate: -1 }),
      device('autoDoser', { startHour: 7.5 }),
      device('autoFeeder', { amount: -0.1 }),
      { type: 'setRoom', settings: { roomHumidity: 101 } },
      { type: 'setTap', settings: { tapGh: -1 } },
    ];
    for (const action of nonsense) {
      const { state, message } = applyAction(tank, action);
      expect(state, JSON.stringify(action)).toBe(tank);
      expect(message.length).toBeGreaterThan(0);
    }
  });
});

describe('the passive readings after a setting', () => {
  it('are those of the tank as it is then set', () => {
    const still = applyAction(tank, { type: 'setDevice', device: 'filter', settings: { enabled: false } }).state;
    expect([tank.resources.flow > 0, still.resources.flow]).toEqual([true, 0]);
    const bright = applyAction(tank, { type: 'setDevice', device: 'light', settings: { par: 100 } }).state;
    expect(bright.resources.light).toBeCloseTo(2 * tank.resources.light, 10);
    const airy = applyAction(tank, { type: 'setDevice', device: 'airPump', settings: { enabled: true } }).state;
    expect(airy.resources.airFlow).toBeGreaterThan(tank.resources.airFlow);
    for (const state of [still, bright, airy]) expect(settlePassiveResources(state)).toBe(state);
  });
});

it('a filter of another type comes with fresh media, and one only switched off keeps its own', () => {
  const colonised = produce(tank, (draft) => {
    draft.resources.mediaNob = 100;
  });
  const set = (settings: { enabled?: boolean; type?: 'canister' }): number => applyAction(colonised, { type: 'setDevice', device: 'filter', settings }).state.resources.mediaNob;
  expect([set({ enabled: false }), set({ type: 'canister' })]).toEqual([100, 0]);
});
