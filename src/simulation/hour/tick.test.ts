import { describe, it, expect } from 'vitest';
import { produce } from 'immer';
import { tick, openHour, runHour } from './tick.js';
import { createSimulation, type SimulationConfig } from '../create-simulation.js';
import type { SimulationState } from '../tank/state.js';
import { applyAction } from '../actions/index.js';
import { colonised, stock, times } from '../tests/stocking.js';
import { POWERHEAD_FLOW_LPH } from '../equipment/powerhead.js';
import type { HardscapeType } from '../tank/fittings.js';
import { dailyLightIntegral, MAX_LIGHT_PAR } from '../equipment/light.js';
import { holdingEggs } from '../tests/fish.js';
import { spawnsAt } from '../livestock/brood.js';
import { ROOM_DAILY_SWING } from '../water/temperature-drift.js';
import { bloomAt } from '../tests/blooms.js';
import { tankConditions } from './conditions.js';
import type { Conditions } from '../tank/conditions.js';
import { getFilterFlow } from '../equipment/filter.js';
import { calculateSurface } from '../equipment/surface.js';
import { faultText } from '../tank/effects.js';
import { sum } from '../base/sum.js';
import { STOCKS } from '../tank/resources/index.js';
import { nonFinitePaths } from '../../leaves.js';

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

  it('runs the heater below target and rests it at it, as the hour tells', () => {
    const heater = (initialTemperature: number): boolean =>
      runHour(
        createSimulation({
          tankCapacity: 100,
          initialTemperature,
          roomTemperature: initialTemperature + ROOM_DAILY_SWING,
          heater: { enabled: true, targetTemperature: 25, wattage: 100 },
        })
      ).transfers.some(({ cause }) => cause === 'heater');

    expect(heater(22)).toBe(true);
    expect(heater(25)).toBe(false);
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

  it('reads flow and surface off the equipment as each hour opens', () => {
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
    const [before, after] = [state, changed].map((tank) => runHour(tank).conditions) as [Conditions, Conditions];

    expect(before).toMatchObject({ flow: getFilterFlow('canister', 100) + POWERHEAD_FLOW_LPH[240], surface: calculateSurface(state) });
    expect(after).toMatchObject({ flow: POWERHEAD_FLOW_LPH[850], surface: calculateSurface(state) });
  });

  it('lights the substrate through the water column as it stands', () => {
    const state = createSimulation({
      tankCapacity: 100,
      light: { enabled: true, par: 150, schedule: { startHour: 0, duration: 24 } },
    });
    const green = produce(state, (draft) => void (draft.algae.greenWater = bloomAt(draft, 'greenWater', 60)));

    expect(runHour(green).conditions.light.floor.par).toBeLessThan(runHour(state).conditions.light.floor.par);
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

  it('raises alerts on the state the hour left behind', () => {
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

describe('an hour that takes a stock past its bound', () => {
  const { max } = STOCKS.temperature.bounds;
  const boiling = produce(createSimulation({ tankCapacity: 50, initialTemperature: max - 0.2 }, 1), (draft) => {
    draft.equipment.heater = { ...draft.equipment.heater, targetTemperature: 90, wattage: 5000 };
  });

  it('hands back the fault with its cause, its ledger the tank’s, and tells it among its lines', () => {
    const { faults, transfers, logs, end } = runHour(boiling);
    expect(faults).toEqual([{ resource: 'temperature', cause: 'heater', past: expect.any(Number), bound: 'max' }]);
    expect(faults[0]!.past).toBeGreaterThan(10);

    const moved = sum(transfers.flatMap((transfer) => (transfer.resource === 'temperature' ? [transfer.delta] : [])));
    expect(end.resources.temperature).toBe(max);
    expect(boiling.resources.temperature + moved).toBeCloseTo(max, 9);
    expect(logs.filter(({ severity }) => severity === 'error')).toEqual([
      expect.objectContaining({ tick: boiling.tick + 1, source: 'heater', message: faultText(faults[0]!) }),
    ]);
  });

  it.each([NaN, Infinity])('leaves the water as warm as it was under a heater of %s W', (wattage) => {
    const broken = produce(boiling, (draft) => void (Object.assign(draft.equipment.heater, { targetTemperature: Infinity, wattage })));
    const { faults, end } = runHour(broken);
    expect(faults.map(({ resource, cause }) => [resource, cause])).toContainEqual(['temperature', 'heater']);
    expect(nonFinitePaths(end.resources)).toEqual([]);
  });

  it('loses a gas of no finite amount alone, before anything breathes it', () => {
    const gassed = produce(createSimulation({ tankCapacity: 50, co2Generator: { enabled: true } }, 1), (draft) => {
      Object.assign(draft.equipment.co2Generator, { bubbleRate: NaN, schedule: { startHour: 0, duration: 24 } });
    });
    const { faults, end } = runHour(gassed);
    expect(faults).toEqual([{ resource: 'co2', cause: 'co2-generator', past: NaN, bound: null }]);
    expect(end.standingFaults).toMatchObject([{ resource: 'co2', cause: 'co2-generator', bound: null }]);
    expect(nonFinitePaths(end)).toEqual(['equipment.co2Generator.bubbleRate']);
  });

  it('leaves a tank that runs on', () => {
    let state = boiling;
    for (let hour = 0; hour < 48; hour++) state = tick(state);
    expect(state.tick).toBe(boiling.tick + 48);
    expect(nonFinitePaths(state)).toEqual([]);
  });
});

describe('a room at either edge of what it can be', () => {
  const { min, max } = STOCKS.temperature.bounds;
  const [coldest, hottest] = [min + ROOM_DAILY_SWING, max - ROOM_DAILY_SWING];
  it.each([
    ['coldest', coldest, min],
    ['hottest', hottest, max],
  ])('keeps the water inside its bounds with no fault, at its %s', (_, roomTemperature, initialTemperature) => {
    const light = { enabled: true, par: MAX_LIGHT_PAR, schedule: { startHour: 8, duration: 12 } };
    let state = createSimulation({ tankCapacity: 20, initialTemperature, roomTemperature, light }, 1);
    for (let hour = 0; hour < 7 * 24; hour++) {
      const { faults, end } = runHour(state);
      expect(faults).toEqual([]);
      state = end;
    }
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
      draft.lightByHour = new Array(24).fill(-1);
    });
    for (let hour = 1; hour <= 30; hour++) {
      const { conditions, end } = runHour(state);
      state = end;
      expect(state.lightByHour[state.tick % 24]).toBe(conditions.light.floor.par);
      expect(state.lightByHour.filter((par) => par === -1)).toHaveLength(Math.max(0, 24 - hour));
    }
    expect(state.lightByHour.every((par) => par >= 0)).toBe(true);
  });

  it('holds the daily light integral constant through day and night under a steady schedule', () => {
    let state = scheduled();
    const daily = dailyLightIntegral(state.lightByHour);
    for (let hour = 0; hour < 72; hour++) {
      state = tick(state);
      expect(dailyLightIntegral(state.lightByHour)).toBeCloseTo(daily, 10);
    }
  });

  it('empties over a day when the fixture dies', () => {
    let state = produce(scheduled(), (draft) => {
      draft.equipment.light.enabled = false;
    });
    for (let hour = 0; hour < 24; hour++) state = tick(state);
    expect(dailyLightIntegral(state.lightByHour)).toBe(0);
  });
});

describe('openHour', () => {
  it('lands the hour the tick runs, not the one it was handed', () => {
    let state = createSimulation({
      tankCapacity: 100,
      light: { enabled: true, par: 90, schedule: { startHour: 8, duration: 12 } },
    });
    while (state.tick < 7) state = tick(state);

    const { tank: { state: opened }, conditions } = openHour(state);

    expect(tankConditions(state).light.floor.par).toBe(0);
    expect(opened.tick).toBe(8);
    expect(conditions.light.floor.par).toBeGreaterThan(0);
    expect(tick(state).lightByHour[8]).toBe(conditions.light.floor.par);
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

  function fortnight(rngSeed: number): SimulationState {
    const stocked = stock(colonised(createSimulation(TANK, rngSeed)), ...ROSTER);
    let state: SimulationState = {
      ...stocked,
      fish: stocked.fish.map((fish) => holdingEggs(fish, fish.sex === 'female' ? spawnsAt(fish.species) - 1 : 20)),
    };
    for (let hour = 1; hour <= 14 * 24; hour++) {
      if (hour % 24 === 9) state = applyAction(state, { type: 'feed', amount: 0.15 }).state;
      state = tick(state);
    }
    return state;
  }

  it('runs a breeding tank to the same state twice from one rng seed', () => {
    const first = fortnight(2026);
    const second = fortnight(2026);

    expect(first.logs.map(({ event }) => event)).toContain('eggs-laid');
    expect(first).toEqual(second);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  }, 60_000);

  it('sends the same tank down a different life on a different rng seed', () => {
    expect(fortnight(2026)).not.toEqual(fortnight(9001));
  }, 60_000);

  it('picks up mid-stream when a serialised tank is handed back', () => {
    const halfway = fortnight(2026);
    const resumed: SimulationState = JSON.parse(JSON.stringify(halfway));

    expect(tick(resumed)).toEqual(tick(halfway));
  }, 60_000);
});
