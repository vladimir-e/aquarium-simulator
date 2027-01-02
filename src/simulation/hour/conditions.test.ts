import { describe, it, expect } from 'vitest';
import { produce } from 'immer';
import { floorPar, tankConditions } from './conditions.js';
import type { Conditions } from '../tank/conditions.js';
import { bloomAt } from '../tests/blooms.js';
import { plantRecord } from '../tests/plant.js';
import { createSimulation, type SimulationConfig } from '../create-simulation.js';
import type { SimulationState } from '../tank/state.js';
import { runHour, tick } from './tick.js';
import { waterExtinction, WATER_ATTENUATION_PER_CM } from '../flora/algae/light-loss.js';
import { calculateTankHeight } from '../base/geometry.js';
import { getFilterFlow } from '../equipment/filter.js';
import { createHardscapeItem } from '../equipment/hardscape.js';
import { calculateParAtDepth, dailyLightIntegral } from '../equipment/light.js';
import { POWERHEAD_FLOW_LPH } from '../equipment/powerhead.js';
import { calculateSurface } from '../equipment/surface.js';

const bare: SimulationConfig = {
  tankCapacity: 100,
  filter: { enabled: false },
  substrate: { type: 'none' },
  powerhead: { enabled: false },
};

const tank = (overrides: Partial<SimulationConfig> = {}): SimulationState => createSimulation({ ...bare, ...overrides });

const planted = produce(
  tank({
    filter: { enabled: true, type: 'sponge' },
    substrate: { type: 'aqua_soil' },
    hardscape: { items: [createHardscapeItem('wood', 'driftwood')] },
    light: { enabled: true, par: 90, schedule: { startHour: 0, duration: 12 } },
    co2Generator: { enabled: true },
  }),
  (draft) => {
    draft.plants = [
      plantRecord({ id: 'sword', species: 'amazon_sword', size: 80 }),
      plantRecord({ id: 'carpet', species: 'monte_carlo', size: 60 }),
    ];
    draft.algae.greenWater = bloomAt(draft, 'greenWater', 20);
    draft.algae.film = bloomAt(draft, 'film', 30);
  }
);

describe('a tank’s conditions', () => {
  it('are the same read twice, and off the tank saved and opened again', () => {
    const before = JSON.stringify(planted);
    const read = tankConditions(planted);
    expect(tankConditions(planted)).toEqual(read);
    expect(tankConditions(JSON.parse(before) as SimulationState)).toEqual(read);
    expect(JSON.stringify(planted)).toBe(before);
  });

  it('are what the hour runs on, read again off the tank it opened', () => {
    let state = planted;
    for (let hour = 0; hour < 14; hour++) {
      const { opened, conditions, end } = runHour(state);
      expect(tankConditions(opened)).toEqual(conditions);
      state = end;
    }
  });

  it('do not move with the gases, which turn over within the hour', () => {
    const gassed = produce(planted, (draft) => void Object.assign(draft.resources, { oxygen: 1, co2: 60 }));
    expect(tankConditions(gassed)).toEqual(tankConditions(planted));
  });
});

describe('the current', () => {
  it('sums the filter and powerhead that are running', () => {
    const { flow } = tankConditions(tank({ filter: { enabled: true, type: 'canister' }, powerhead: { enabled: true, flowRateGPH: 600 } }));
    expect(flow).toBe(getFilterFlow('canister', 100) + POWERHEAD_FLOW_LPH[600]);
  });

  it('counts nothing for disabled devices', () => {
    const still = tankConditions(tank({ filter: { enabled: false, type: 'sponge' }, powerhead: { enabled: false, flowRateGPH: 850 } }));
    expect([still.flow, still.airFlow]).toEqual([0, 0]);
  });

  it('bubbles alike through a stone and an air-driven filter, and twice as hard through both', () => {
    const air = (stone: boolean, sponge: boolean): number =>
      tankConditions(tank({ airPump: { enabled: stone }, filter: { enabled: sponge, type: 'sponge' } })).airFlow;
    expect(air(true, false)).toBeGreaterThan(0);
    expect(air(false, true)).toBe(air(true, false));
    expect(air(true, true)).toBe(2 * air(true, false));
  });
});

describe('the light at the floor', () => {
  const atFloor = (capacity: number, surfacePar: number): number =>
    calculateParAtDepth(surfacePar, calculateTankHeight(capacity), WATER_ATTENUATION_PER_CM);

  const lit = (tick: number, light: Partial<SimulationState['equipment']['light']> = {}, capacity = 100): number =>
    floorPar(
      produce(tank({ tankCapacity: capacity }), (draft) => {
        draft.tick = tick;
        Object.assign(draft.equipment.light, light);
      })
    );

  it('is the fixture’s through the water while scheduled', () => {
    const light = lit(10, { par: 150, schedule: { startHour: 8, duration: 10 } });
    expect(light).toBeCloseTo(atFloor(100, 150), 10);
    expect(light).toBeLessThan(150);
  });

  it('comes through the green water standing in the column, and not through the film on the glass', () => {
    const bloomed = (greenWater: number, film: number): SimulationState =>
      produce(tank(), (draft) => {
        draft.tick = 10;
        draft.algae.greenWater = bloomAt(draft, 'greenWater', greenWater);
        draft.algae.film = bloomAt(draft, 'film', film);
      });
    const green = bloomed(50, 0);

    expect(floorPar(green)).toBeCloseTo(calculateParAtDepth(green.equipment.light.par, calculateTankHeight(100), waterExtinction(green)), 10);
    expect(floorPar(green)).toBeLessThan(floorPar(bloomed(0, 0)));
    expect(floorPar(bloomed(0, 90))).toBe(floorPar(bloomed(0, 0)));
  });

  it('is none when disabled or off schedule', () => {
    expect(lit(10, { enabled: false })).toBe(0);
    expect(lit(20, { schedule: { startHour: 8, duration: 10 } })).toBe(0);
  });

  it('reads the hour of day off the tick, across days and midnight', () => {
    const overnight = { par: 50, schedule: { startHour: 22, duration: 8 } };
    expect(lit(23, overnight)).toBeCloseTo(atFloor(100, 50), 10);
    expect(lit(24 + 2, overnight)).toBeCloseTo(atFloor(100, 50), 10);
    expect(lit(48 + 10, overnight)).toBe(0);
  });

  it('is harder on a shallow tank than a deep one', () => {
    const at = (capacity: number): number => lit(10, { par: 90 }, capacity);
    expect(at(20)).toBeGreaterThan(at(40));
    expect(at(40)).toBeGreaterThan(at(150));
    expect(at(150)).toBeGreaterThan(at(300));
  });

  it('is the one light every plant and bloom reads theirs off, now and over the day', () => {
    const { floor, plants, blooms } = tankConditions(planted).light;
    expect(floor).toEqual({ par: floorPar(planted), dailyLight: dailyLightIntegral(planted.lightByHour) });
    for (const { par, dailyLight } of [...Object.values(plants), ...Object.values(blooms)]) {
      expect(par / floor.par).toBeCloseTo(dailyLight / floor.dailyLight, 12);
    }
  });

  it('goes at once with the lamp switched off, and out of the day’s only as the hours are lived', () => {
    const lived = tick(planted);
    const off = produce(lived, (draft) => void (draft.equipment.light.enabled = false));
    const [before, after] = [lived, off].map((state) => tankConditions(state).light);
    expect(before.floor.par).toBeGreaterThan(0);
    expect(after.floor).toEqual({ par: 0, dailyLight: before.floor.dailyLight });
    for (const id of Object.keys(before.plants)) expect(after.plants[id].dailyLight).toBe(before.plants[id].dailyLight);
    expect(tankConditions(tick(off)).light.floor.dailyLight).toBeLessThan(before.floor.dailyLight);
  });
});

describe('the surface', () => {
  it('is the tank’s open surfaces, whatever runs in it', () => {
    const surface = ({ surface }: Conditions): number => surface;
    const stopped = produce(planted, (draft) => void (draft.equipment.filter.enabled = false));
    expect(surface(tankConditions(planted))).toBe(calculateSurface(planted));
    expect(surface(tankConditions(stopped))).toBe(calculateSurface(planted));
  });
});
