import { describe, expect, it } from 'vitest';
import { produce } from 'immer';
import { POWERED_DEVICES, isPowered } from '../equipment/power.js';
import type { PoweredDevice } from '../tank/fittings.js';
import { tankConditions } from '../hour/conditions.js';
import { swapFilter } from './refit.js';
import { floorLight } from '../flora/plants/canopy.js';
import { createSimulation } from '../create-simulation.js';
import type { SimulationState } from '../tank/state.js';
import type { Opened } from '../tank/system.js';
import { openHour, tick } from '../hour/tick.js';
import { applyAction } from './index.js';
import type { ActionResult } from './types.js';

const always = { startHour: 0, duration: 24 };

/** A cold, low tank with every device on and something for each to do in the hour ahead. */
const tank = produce(
  createSimulation(
    {
      tankCapacity: 100,
      heater: { enabled: true },
      ato: { enabled: true },
      filter: { enabled: true, type: 'canister' },
      powerhead: { enabled: true },
      light: { enabled: true, schedule: always },
      co2Generator: { enabled: true, schedule: always },
      airPump: { enabled: true },
      autoDoser: { enabled: true, startHour: 1 },
      autoFeeder: { enabled: true, startHour: 1 },
    },
    1
  ),
  (draft) => {
    draft.resources.temperature = 15;
    draft.resources.water = 90;
  }
);

const cut = (state: SimulationState, device: PoweredDevice, hours: number): ActionResult => applyAction(state, { type: 'cutPower', device, hours });
const off = (state: SimulationState, device: PoweredDevice): SimulationState => applyAction(state, { type: 'setDevice', device, settings: { enabled: false } }).state;
const ticked = (state: SimulationState, hours: number): SimulationState => Array.from({ length: hours }).reduce<SimulationState>((at) => tick(at), state);
const hour = ({ tank: { held, transfers, state: { resources } }, conditions }: Opened): object => ({ held, transfers, resources, conditions });

describe('a device whose power is cut', () => {
  it.each(POWERED_DEVICES)('%s does what it does switched off, and stays set as it was', (device) => {
    const out = cut(tank, device, 2).state;
    const stopped = off(tank, device);
    expect(out.equipment[device]).toEqual({ ...tank.equipment[device], outUntil: tank.tick + 2 });
    expect(out.resources).toEqual(stopped.resources);
    expect(hour(openHour(out))).toEqual(hour(openHour(stopped)));
    expect(hour(openHour(out))).not.toEqual(hour(openHour(tank)));
  });

  it('leaves the floor dark without the lamp, and an air-driven filter no bubbles', () => {
    expect([floorLight(tank) > 0, floorLight(cut(tank, 'light', 2).state)]).toEqual([true, 0]);
    const sponged = off(swapFilter(tank, 'sponge').state, 'airPump');
    expect(tankConditions(sponged).airFlow).toBeGreaterThan(0);
    expect(tankConditions(cut(sponged, 'filter', 2).state).airFlow).toBe(0);
  });

  it('is out for exactly its hours, and has its power for whoever comes to the tank at the tick they end', () => {
    const last = ticked(cut(tank, 'filter', 3).state, 3);
    expect(last.tick).toBe(tank.tick + 3);
    expect(last.resources).toEqual(ticked(off(tank, 'filter'), 3).resources);
    expect(isPowered(ticked(cut(tank, 'filter', 3).state, 2).equipment.filter)).toBe(false);
    expect(isPowered(last.equipment.filter)).toBe(true);
    const back = tick(last);
    expect(tankConditions(back).flow).toBeCloseTo(tankConditions(tick(tank)).flow, 0);
    expect(back.equipment.filter).not.toHaveProperty('outUntil');
    expect(back.logs.filter(({ event }) => event === 'power-cut' || event === 'power-restored')).toMatchObject([
      { tick: tank.tick, source: 'user', event: 'power-cut', device: 'filter', until: tank.tick + 3 },
      { tick: tank.tick + 3, source: 'power', event: 'power-restored', device: 'filter' },
    ]);
  });

  it('stays out until the later end of two outages, and back at once for none', () => {
    const out = cut(tank, 'filter', 6).state;
    expect(cut(out, 'filter', 4)).toMatchObject({ state: out, outcome: 'idle' });
    expect(cut(out, 'filter', 8).state.equipment.filter.outUntil).toBe(tank.tick + 8);
    const { state: back, message } = cut(out, 'filter', 0);
    expect(message).toBe('The filter has power again');
    expect(cut(off(out, 'filter'), 'filter', 0).message).toBe('The filter has power again, and is switched off');
    expect(cut(off(tank, 'filter'), 'filter', 0)).toMatchObject({ outcome: 'idle', message: "The filter's power is not cut" });
    expect([back.equipment, back.resources]).toEqual([tank.equipment, tank.resources]);
  });

  it('stays off after it where it was switched off during it', () => {
    const after = ticked(off(cut(tank, 'filter', 2).state, 'filter'), 4);
    expect(after.equipment.filter).toMatchObject({ enabled: false });
    expect(tankConditions(after).flow).toBe(tankConditions(ticked(off(tank, 'filter'), 4)).flow);
    expect(after.logs.find(({ event }) => event === 'power-restored')!.message).toBe('The filter has power again, and is switched off');
  });

  it('has its power in a tank built from its settings', () => {
    const out = cut(tank, 'light', 5).state;
    expect(createSimulation({ tankCapacity: 50, light: out.equipment.light }, 1).equipment.light).toEqual(tank.equipment.light);
  });
});
