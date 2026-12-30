import { describe, it, expect } from 'vitest';
import { produce } from 'immer';
import { tick, settleEnvironment } from './tick.js';
import { createSimulation, type SimulationConfig, type SimulationState } from './state.js';
import { applyAction } from './actions/index.js';
import { DEFAULT_CONFIG, type TunableConfig } from './config/index.js';
import { colonised, stock, times } from './tests/stocking.js';
import { getSubstrateSurface } from './equipment/substrate.js';
import { POWERHEAD_FLOW_LPH } from './equipment/powerhead.js';
import type { HardscapeType } from './equipment/hardscape.js';
import { dailyLightIntegral } from './equipment/light.js';
import { BREEDING_TANK_MS } from './tests/breeding-tank.js';
import { holdingEggs } from './tests/fish.js';
import { spawnsAt } from './systems/brood.js';

describe('tick', () => {
  const still = (): SimulationState =>
    createSimulation({ tankCapacity: 100, initialTemperature: 22, roomTemperature: 22 });

  it('advances the clock by one hour without touching the state it was given', () => {
    const state = still();
    const next = tick(state);

    expect(next.tick).toBe(1);
    expect(next).not.toBe(state);
    expect(state.tick).toBe(0);
  });

  it('drifts temperature toward the room and evaporates water', () => {
    const state = tick(
      createSimulation({ tankCapacity: 100, initialTemperature: 28, roomTemperature: 22 })
    );

    expect(state.resources.temperature).toBeLessThan(28);
    expect(state.resources.temperature).toBeGreaterThan(22);
    expect(state.resources.water).toBeLessThan(100);
  });

  it('switches the heater on below target and off at it', () => {
    const steadyRoom: TunableConfig = {
      ...DEFAULT_CONFIG,
      temperature: { ...DEFAULT_CONFIG.temperature, roomDailySwing: 0 },
    };
    const heater = (initialTemperature: number, isOn: boolean): boolean =>
      tick(
        createSimulation({
          tankCapacity: 100,
          initialTemperature,
          roomTemperature: initialTemperature,
          heater: { enabled: true, isOn, targetTemperature: 25, wattage: 100 },
        }),
        steadyRoom
      ).equipment.heater.isOn;

    expect(heater(22, false)).toBe(true);
    expect(heater(25, true)).toBe(false);
  });

  it('warms a tank with the heater on against one without', () => {
    const run = (enabled: boolean): number =>
      tick(
        createSimulation({
          tankCapacity: 100,
          initialTemperature: 22,
          roomTemperature: 20,
          heater: { enabled, targetTemperature: 25, wattage: 100 },
        })
      ).resources.temperature;

    expect(run(true)).toBeGreaterThan(run(false));
  });

  it('recalculates flow and surface from the equipment every tick', () => {
    const state = createSimulation({
      tankCapacity: 100,
      filter: { enabled: true, type: 'canister' },
      powerhead: { enabled: true, flowRateGPH: 240 },
    });
    const changed = produce(state, (draft) => {
      draft.equipment.filter.enabled = false;
      draft.equipment.substrate.type = 'none';
      draft.equipment.powerhead.flowRateGPH = 850;
    });
    const next = tick(changed);

    expect(tick(state).resources.surface).toBe(state.resources.surface);
    expect(next.resources.flow).toBe(POWERHEAD_FLOW_LPH[850]);
    expect(next.resources.surface).toBe(state.resources.surface - getSubstrateSurface(state.equipment.substrate.type, 100));
  });

  it('lights the substrate through the water column the config describes', () => {
    const state = createSimulation({
      tankCapacity: 100,
      light: { enabled: true, par: 150, schedule: { startHour: 0, duration: 24 } },
    });
    const murky: TunableConfig = {
      ...DEFAULT_CONFIG,
      optics: {
        ...DEFAULT_CONFIG.optics,
        waterAttenuationPerCm: DEFAULT_CONFIG.optics.waterAttenuationPerCm * 4,
      },
    };

    expect(tick(state, murky).resources.light).toBeLessThan(
      tick(state, DEFAULT_CONFIG).resources.light
    );
  });

  it('runs the scape: driftwood spends its tannins and KH, calcite adds KH and GH', () => {
    const scaped = (type: HardscapeType): SimulationState =>
      createSimulation({
        tankCapacity: 100,
        initialTemperature: 22,
        roomTemperature: 22,
        tapKh: 2,
        hardscape: { items: [{ id: 'piece', type }] },
      });

    const wood = scaped('driftwood');
    const aged = tick(wood);
    expect(aged.equipment.hardscape.items[0]!.tannins).toBeLessThan(
      wood.equipment.hardscape.items[0]!.tannins
    );
    expect(aged.resources.kh).toBeLessThan(wood.resources.kh);

    const rock = scaped('calcite_rock');
    const dissolved = tick(rock);
    expect(dissolved.resources.kh).toBeGreaterThan(rock.resources.kh);
    expect(dissolved.resources.gh).toBeGreaterThan(rock.resources.gh);
  });

  it('raises alerts on the state the passive tier left behind', () => {
    const state = produce(createSimulation({ tankCapacity: 100 }), (draft) => {
      draft.resources.water = 15;
    });
    const next = tick(state);

    expect(next.logs.length).toBeGreaterThan(state.logs.length);
    expect(next.logs.some((log) => log.source === 'evaporation' && log.severity === 'warning')).toBe(
      true
    );
  });
});

describe('the light history', () => {
  const scheduled = (): SimulationState =>
    createSimulation({
      tankCapacity: 100,
      light: { enabled: true, par: 90, schedule: { startHour: 8, duration: 12 } },
    });

  it('rewrites the slot for the hour of day each tick lands on, and only that one', () => {
    let state = produce(scheduled(), (draft) => {
      draft.resources.lightByHour = new Array(24).fill(-1);
    });
    for (let hour = 1; hour <= 30; hour++) {
      state = tick(state);
      expect(state.resources.lightByHour[state.tick % 24]).toBe(state.resources.light);
      expect(state.resources.lightByHour.filter((par) => par === -1)).toHaveLength(Math.max(0, 24 - hour));
    }
    expect(state.resources.lightByHour.every((par) => par >= 0)).toBe(true);
  });

  it('holds the daily light integral constant through day and night under a steady schedule', () => {
    let state = scheduled();
    const daily = dailyLightIntegral(state.resources.lightByHour);
    for (let hour = 0; hour < 72; hour++) {
      state = tick(state);
      expect(dailyLightIntegral(state.resources.lightByHour)).toBeCloseTo(daily, 10);
    }
  });

  it('empties over a day when the fixture dies', () => {
    let state = produce(scheduled(), (draft) => {
      draft.equipment.light.enabled = false;
    });
    for (let hour = 0; hour < 24; hour++) state = tick(state);
    expect(dailyLightIntegral(state.resources.lightByHour)).toBe(0);
  });
});

describe('settleEnvironment', () => {
  it('lands the hour the tick runs, not the one it was handed', () => {
    let state = createSimulation({
      tankCapacity: 100,
      light: { enabled: true, par: 90, schedule: { startHour: 8, duration: 12 } },
    });
    while (state.tick < 7) state = tick(state);

    const settled = settleEnvironment(state).state;

    expect(state.resources.light).toBe(0);
    expect(settled.tick).toBe(8);
    expect(settled.resources.light).toBeGreaterThan(0);
    expect(tick(state).resources.light).toBe(settled.resources.light);
  });
});

describe('tick determinism', () => {
  const TANK: SimulationConfig = {
    tankCapacity: 150,
    substrate: { type: 'aqua_soil' },
    filter: { enabled: true, type: 'canister' },
    heater: { enabled: true, targetTemperature: 26, wattage: 200 },
    ato: { enabled: true },
  };

  const ROSTER = [
    ...times(3, { type: 'addFish', species: 'neon_tetra', sex: 'female' }),
    ...times(2, { type: 'addFish', species: 'neon_tetra', sex: 'male' }),
    ...times(2, { type: 'addPlant', species: 'java_fern', initialSize: 90 }),
  ];

  const UNEATEN_EGGS: TunableConfig = {
    ...DEFAULT_CONFIG,
    livestock: { ...DEFAULT_CONFIG.livestock, eggPredationRate: 0 },
  };

  function fortnight(rngSeed: number): SimulationState {
    const stocked = stock(colonised(createSimulation(TANK, rngSeed)), ...ROSTER);
    let state: SimulationState = {
      ...stocked,
      fish: stocked.fish.map((fish) => holdingEggs(fish, fish.sex === 'female' ? spawnsAt(fish.species) - 1 : 20)),
    };
    for (let hour = 1; hour <= 14 * 24; hour++) {
      if (hour % 24 === 9) state = applyAction(state, { type: 'feed', amount: 0.15 }).state;
      state = tick(state, UNEATEN_EGGS);
    }
    return state;
  }

  it('runs a breeding tank to the same state twice from one rng seed', () => {
    const first = fortnight(2026);
    const second = fortnight(2026);

    expect(first.fish.length).toBeGreaterThan(5);
    expect(first).toEqual(second);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  }, BREEDING_TANK_MS);

  it('sends the same tank down a different life on a different rng seed', () => {
    expect(fortnight(2026)).not.toEqual(fortnight(9001));
  }, BREEDING_TANK_MS);

  it('picks up mid-stream when a serialised tank is handed back', () => {
    const halfway = fortnight(2026);
    const resumed: SimulationState = JSON.parse(JSON.stringify(halfway));

    expect(tick(resumed)).toEqual(tick(halfway));
  }, BREEDING_TANK_MS);
});
