import { describe, it, expect } from 'vitest';
import { produce } from 'immer';
import { createSimulation, type SimulationState } from '../state.js';
import { applyAction } from '../actions/index.js';
import { atoUpdate } from '../equipment/ato.js';
import { processEquipment } from '../equipment/index.js';
import { CO2_MASS_RATE } from '../equipment/co2-generator.js';
import { DEFAULT_CONFIG } from '../config/index.js';
import { getDkh } from '../resources/helpers.js';
import { netSource } from '../systems/gas-exchange.js';
import { applyEffects } from './effects.js';
import { blend } from './blending.js';
import { boundCarbon } from './carbonate.js';
import { calculateCo2Saturation, calculateO2Saturation } from './gases.js';

describe('blend', () => {
  it('is the volume-weighted mean, holding exactly what both waters brought', () => {
    expect(blend(26, 50, 20, 50)).toBe(23);
    expect(blend(0.613, 66.67, 7.2191, 33.33) * 100).toBeCloseTo(0.613 * 66.67 + 7.2191 * 33.33, 10);
  });

  it('keeps the existing value with nothing added, and takes the added value into an empty tank', () => {
    expect(blend(25, 100, 20, 0)).toBe(25);
    expect(blend(25, 0, 20, 0)).toBe(25);
    expect(blend(25, 0, 20, 100)).toBe(20);
  });
});

describe('tap water', () => {
  const LEVEL = 80;
  const low = produce(
    createSimulation({ tankCapacity: 100, tapKh: 6, tapWaterTemperature: 15, initialTemperature: 26, substrate: { type: 'none' }, ato: { enabled: true } }),
    (draft) => {
      Object.assign(draft.resources, { water: LEVEL, oxygen: 4, co2: 0.2 });
    }
  );
  const carbon = (co2: number, dkh: number): number => co2 + boundCarbon(co2, dkh);
  const carbonIn = ({ resources: { co2, kh, water } }: SimulationState): number => carbon(co2, getDkh(kh, water)) * water;
  const oxygenIn = ({ resources }: SimulationState): number => resources.oxygen * resources.water;
  const tapCo2 = calculateCo2Saturation(15, low.environment.roomCo2);

  it.each([
    ['a top-off', 0, applyAction(low, { type: 'topOff' }).state],
    ['the ATO', 0, applyEffects(low, atoUpdate(low))],
    ['a water change', 0.25, applyAction(low, { type: 'waterChange', amount: 0.25 }).state],
  ])('brings exactly the heat, oxygen and carbon of its own litres in %s', (_name, removed, filled) => {
    const { resources } = filled;
    const added = 100 - (1 - removed) * LEVEL;
    expect(resources.water).toBeCloseTo(100, 12);
    expect(resources.temperature * 100).toBeCloseTo(26 * (100 - added) + 15 * added, 9);
    expect(oxygenIn(filled) - (1 - removed) * oxygenIn(low)).toBeCloseTo(calculateO2Saturation(15) * added, 9);
    expect((carbonIn(filled) - (1 - removed) * carbonIn(low)) / (carbon(tapCo2, 6) * added)).toBeCloseTo(1, 9);
  });

  it('is in the tank before the injector meters into it, so the hour adds exactly the injected mass', () => {
    const injecting = produce(low, (draft) => {
      draft.equipment.co2Generator = { enabled: true, bubbleRate: 2, isOn: false, schedule: { startHour: 0, duration: 24 } };
    });
    const { state, effects } = processEquipment(injecting, DEFAULT_CONFIG);
    expect(state.resources.water).toBe(100);
    expect(netSource(effects).co2 * state.resources.water).toBeCloseTo(2 * CO2_MASS_RATE, 9);
  });
});
