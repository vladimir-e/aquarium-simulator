import { describe, it, expect } from 'vitest';
import { applyAction, type Action } from './actions/index.js';
import type { DeviceSettings } from './tank/fittings.js';
import { logText } from './tank/logging.js';
import { FOOD_RECIPE } from './base/organics.js';
import { createSimulation, DEFAULT_HEATER } from './create-simulation.js';
import { calculateTankHeight } from './base/geometry.js';
import { WATER_ATTENUATION_PER_CM } from './flora/algae/light-loss.js';
import { DEFAULT_FILTER } from './equipment/filter.js';
import { tankConditions } from './hour/conditions.js';
import {
  calculateParAtDepth,
  dailyLightIntegral,
  MAX_LIGHT_PAR,
  scheduledLightByHour,
} from './equipment/light.js';
import { DEFAULT_POWERHEAD } from './equipment/powerhead.js';
import { DEFAULT_SUBSTRATE } from './equipment/substrate.js';
import { STOCKS } from './tank/resources/index.js';
import { ROOM_DAILY_SWING } from './water/temperature-drift.js';
import { tick } from './hour/tick.js';

describe('createSimulation', () => {
  it('opens a full tank at tick 0, at the temperatures it is given', () => {
    const state = createSimulation({ tankCapacity: 200, initialTemperature: 22, roomTemperature: 20 });

    expect(state.tick).toBe(0);
    expect(state.tank.capacity).toBe(200);
    expect(state.resources.water).toBe(200);
    expect(state.resources.temperature).toBe(22);
    expect(state.environment.roomTemperature).toBe(20);
  });

  it('fits the defaults to every device it is not told about', () => {
    const { equipment } = createSimulation({ tankCapacity: 100 });

    expect(equipment.heater).toEqual(DEFAULT_HEATER);
    expect(equipment.filter).toEqual(DEFAULT_FILTER);
    expect(equipment.powerhead).toEqual(DEFAULT_POWERHEAD);
    expect(equipment.substrate).toEqual(DEFAULT_SUBSTRATE);
  });

  it('merges a partial device config over the defaults', () => {
    const { equipment } = createSimulation({
      tankCapacity: 100,
      heater: { targetTemperature: 28 },
      filter: { type: 'hob' },
      powerhead: { enabled: true },
    });

    expect(equipment.heater).toEqual({ ...DEFAULT_HEATER, targetTemperature: 28 });
    expect(equipment.filter).toEqual({ ...DEFAULT_FILTER, type: 'hob' });
    expect(equipment.powerhead).toEqual({ ...DEFAULT_POWERHEAD, enabled: true });
  });

  it('logs its creation with the tank it built', () => {
    const [log] = createSimulation({
      tankCapacity: 150,
      roomTemperature: 24,
      heater: { enabled: false },
    }).logs;

    expect(log).toMatchObject({ tick: 0, source: 'simulation', severity: 'info' });
    expect(logText(log)).toBe('Simulation created: 150.0 L tank, 24.0°C room, heater disabled');
  });

  it('gives a bigger tank more glass to colonise, in whole cm²', () => {
    const bare = { filter: { enabled: false }, substrate: { type: 'none' as const } };
    const small = tankConditions(createSimulation({ tankCapacity: 75, ...bare })).surface;
    const large = tankConditions(createSimulation({ tankCapacity: 200, ...bare })).surface;

    expect(Number.isInteger(small)).toBe(true);
    expect(large).toBeGreaterThan(small);
  });
});

describe('createSimulation - the light a tank opens on', () => {
  const lit = (startHour: number): number =>
    tankConditions(
      createSimulation({
        tankCapacity: 40,
        light: { enabled: true, par: 90, schedule: { startHour, duration: 12 } },
      })
    ).light.floor.par;

  it('reads what the fixture lands at hour 0, not zero', () => {
    expect(lit(0)).toBeCloseTo(calculateParAtDepth(90, calculateTankHeight(40), WATER_ATTENUATION_PER_CM), 10);
  });

  it('reads nothing when the photoperiod has not started', () => {
    expect(lit(8)).toBe(0);
  });

  it('agrees with the first tick, which lights the same hour', () => {
    const state = createSimulation({
      tankCapacity: 40,
      light: { enabled: true, par: 90, schedule: { startHour: 0, duration: 24 } },
    });

    expect(tankConditions(tick(state)).light.floor.par).toBeCloseTo(tankConditions(state).light.floor.par, 10);
  });

  it('opens on a full day of the schedule', () => {
    const config = {
      tankCapacity: 40,
      light: { enabled: true, par: 90, schedule: { startHour: 8, duration: 12 } },
    };
    const expected = scheduledLightByHour(
      { enabled: true, par: 90, schedule: { startHour: 8, duration: 12 } },
      calculateTankHeight(40),
      WATER_ATTENUATION_PER_CM
    );

    expect(createSimulation(config).lightByHour).toEqual(expected);
    expect(dailyLightIntegral(expected)).toBeGreaterThan(0);
  });

  it('opens on the day of light a day of running it leaves', () => {
    const opened = createSimulation({
      tankCapacity: 40,
      light: { enabled: true, par: 90, schedule: { startHour: 8, duration: 12 } },
    });
    let state = opened;
    for (let hour = 0; hour < 24; hour++) state = tick(state);
    expect(dailyLightIntegral(state.lightByHour)).toBeCloseTo(dailyLightIntegral(opened.lightByHour), 10);
  });
});

describe('createSimulation - numbers a tank could not survive', () => {
  it('refuses a non-finite number wherever it sits in the config', () => {
    expect(() => createSimulation({ tankCapacity: NaN })).toThrow(/tankCapacity is NaN/);
    expect(() =>
      createSimulation({ tankCapacity: 40, heater: { wattage: Infinity } })
    ).toThrow(/heater.wattage is Infinity/);
    expect(() =>
      createSimulation({ tankCapacity: 40, light: { schedule: { startHour: NaN, duration: 10 } } })
    ).toThrow(/light.schedule.startHour is NaN/);
  });

  it('refuses a tank with no volume to be a tank', () => {
    expect(() => createSimulation({ tankCapacity: 0 })).toThrow(/must be positive/);
    expect(() => createSimulation({ tankCapacity: -40 })).toThrow(/must be positive/);
  });

  it('refuses a fixture brighter than the sun, and takes every catalog one', () => {
    expect(() => createSimulation({ tankCapacity: 40, light: { par: 1e6 } })).toThrow(
      /light.par must be 0 to 2000 PAR/
    );
    expect(() => createSimulation({ tankCapacity: 40, light: { par: -1 } })).toThrow(
      /light.par must be 0 to 2000 PAR/
    );
    expect(createSimulation({ tankCapacity: 40, light: { par: MAX_LIGHT_PAR } })).toBeDefined();
  });

  it.each([
    ['heater', { wattage: -1 }],
    ['heater', { targetTemperature: 51 }],
    ['lid', { type: 'glass' }],
    ['filter', { type: 'fluidised' }],
    ['powerhead', { flowRateGPH: 500 }],
    ['light', { schedule: { startHour: 8.5, duration: 10 } }],
    ['co2Generator', { bubbleRate: 50 }],
    ['airPump', { enabled: 'yes' }],
    ['autoDoser', { doseAmountMl: -2 }],
    ['autoFeeder', { amount: -1 }],
    ['autoFeeder', { startHour: 24 }],
  ])('refuses the %s what the act of setting it refuses: %o', (device, settings) => {
    const [setting] = Object.keys(settings);
    expect(() => createSimulation({ tankCapacity: 40, [device]: settings })).toThrow(new RegExp(`${device}\\.${setting} must be .*, got`));
    expect(applyAction(createSimulation({ tankCapacity: 40 }), { type: 'setDevice', device, settings } as Action).outcome).toBe('refused');
  });

  it('leaves behind what the engine kept on a device of another tank: its outage, and the debris in its filter', () => {
    const { equipment: { heater, filter } } = createSimulation({ tankCapacity: 40 });
    const run = { heater: { ...heater, outUntil: 12 }, filter: { ...filter, debris: FOOD_RECIPE, septic: FOOD_RECIPE } };
    expect(createSimulation({ tankCapacity: 40, ...run }).equipment).toMatchObject({ heater, filter });
    expect(createSimulation({ tankCapacity: 40, ...run }).equipment.heater).not.toHaveProperty('outUntil');
  });

  it('refuses a setting the device does not have, as the act does', () => {
    const settings = { target: 28 } as Partial<DeviceSettings['heater']>;
    expect(() => createSimulation({ tankCapacity: 40, heater: settings })).toThrow(/heater has no target to set/);
    expect(applyAction(createSimulation({ tankCapacity: 40 }), { type: 'setDevice', device: 'heater', settings }).outcome).toBe('refused');
  });

  it('refuses a room or a tap the acts refuse, and water no tank can hold', () => {
    const { min, max } = STOCKS.temperature.bounds;
    const room = [min + ROOM_DAILY_SWING, max - ROOM_DAILY_SWING];
    for (const [setting, [low, high]] of Object.entries({ initialTemperature: [min, max], roomTemperature: room, tapWaterTemperature: [min, max] }) as [string, [number, number]][]) {
      for (const past of [low - 0.1, high + 0.1]) expect(() => createSimulation({ tankCapacity: 40, [setting]: past })).toThrow(new RegExp(`${setting} must be`));
      for (const edge of [low, high]) expect(createSimulation({ tankCapacity: 40, [setting]: edge })).toBeDefined();
    }
    for (const setting of ['roomCo2', 'roomHumidity', 'tapKh', 'tapGh'] as const) expect(() => createSimulation({ tankCapacity: 40, [setting]: -1 })).toThrow(new RegExp(`${setting} must be`));
  });
});
