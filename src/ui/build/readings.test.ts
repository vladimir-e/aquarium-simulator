import { describe, it, expect } from 'vitest';
import {
  computeFishVitality,
  createSimulation,
  FILTER_SPECS,
  FILTER_TYPES,
  FISH_SPECIES_DATA,
  getAirPumpFlow,
  isAirPumpUndersized,
  tick,
  type SimulationConfig,
  type SimulationState,
} from '../../simulation/index.js';
import { produce } from 'immer';
import { READINGS } from '../../readings/index.js';
import { ofFood } from '../../simulation/tests/organics.js';
import { applyAction } from '../../simulation/actions/index.js';
import { DEFAULT_CONFIG, withTunable } from '../../simulation/config/index.js';
import { bacteriaReadout, colonyCount, readHourAhead } from '../run/index.js';
import { calculateParAtDepth } from '../../simulation/equipment/light.js';
import { formatCo2Rate } from '../../simulation/equipment/co2-generator.js';
import { calculateTankHeight } from '../../simulation/core/geometry.js';
import { colonised } from '../../simulation/tests/stocking.js';
import type { UnitSystem } from '../utils/units.js';
import type { EquipmentId } from './devices';
import {
  deviceHint,
  deviceReadings,
  turnover,
  turnoverShort,
  type DeviceHint,
  type DeviceReading,
  type DeviceReadingInput,
} from './readings';

const base: SimulationState = createSimulation({ tankCapacity: 40 });

const UNITS = ['metric', 'imperial'] as const;

function input(state: SimulationState, units: UnitSystem): DeviceReadingInput {
  return { state, config: DEFAULT_CONFIG, ahead: readHourAhead(state, DEFAULT_CONFIG), units };
}

function read(
  id: EquipmentId,
  state: SimulationState = base,
  units: UnitSystem = 'metric'
): DeviceReading[] {
  return deviceReadings(id, input(state, units));
}

function hint(
  id: EquipmentId,
  state: SimulationState = base,
  units: UnitSystem = 'metric'
): DeviceHint | null {
  return deviceHint(id, input(state, units));
}

function value(readings: DeviceReading[], label: string): DeviceReading {
  const found = readings.find((r) => r.label === label);
  if (!found) throw new Error(`no reading labelled ${label}`);
  return found;
}

function at(temperature: number): SimulationState {
  return { ...base, resources: { ...base.resources, temperature } };
}

function enabled(id: 'airPump' | 'co2Generator'): SimulationState {
  return {
    ...base,
    equipment: { ...base.equipment, [id]: { ...base.equipment[id], enabled: true } },
  };
}

describe('heater readings', () => {
  it('measures the water against the target the heater is holding', () => {
    const cold = at(22.5);
    expect(value(read('heater', cold), 'Water now')).toEqual({
      label: 'Water now',
      value: '22.5°C',
      note: '2.5 °C under target',
    });
    expect(value(read('heater'), 'Water now').note).toBe('at target');
  });

  it('converts the gap by scale, not by the freezing offset', () => {
    expect(value(read('heater', at(26), 'imperial'), 'Water now').note).toBe('1.8 °F over target');
  });

  it('reports the element from engine state, and says off when disabled', () => {
    const heating = tick(at(20), DEFAULT_CONFIG);
    expect(heating.equipment.heater.isOn).toBe(true);
    expect(value(read('heater', heating), 'Element').value).toBe('heating');

    const idle = tick(at(28), DEFAULT_CONFIG);
    expect(idle.equipment.heater.isOn).toBe(false);
    expect(value(read('heater', idle), 'Element').value).toBe('idle');

    const unheated: SimulationState = {
      ...base,
      equipment: { ...base.equipment, heater: { ...base.equipment.heater, enabled: false } },
    };
    expect(value(read('heater', unheated), 'Element').value).toBe('off');
    expect(value(read('heater', unheated), 'Water now').note).toBe('unheated');
  });

  it('reads the heat rate off the wattage and the volume it has to warm', () => {
    const metric = value(read('heater'), 'Heat rate');
    const imperial = value(read('heater', base, 'imperial'), 'Heat rate');
    const rate = (reading: DeviceReading): number => Number(reading.value.split(' ')[0]);

    expect(metric.value).toMatch(/^\d+\.\d °C\/h$/);
    expect(metric.note).toBe('100 W in 40 L');
    expect(imperial.value).toMatch(/°F\/h$/);
    expect(imperial.note).toBe('100 W in 11 gal');
    expect(rate(imperial)).toBeCloseTo(rate(metric) * 1.8, 0);
  });

  it('carries the room the tank is standing in, and where it is set', () => {
    expect(value(read('heater'), 'Room')).toEqual({
      label: 'Room',
      value: '22°C',
      note: 'set in Setup',
    });
  });
});

describe('filter readings', () => {
  const SIZING_SWEEP = [
    40, 75, 75.13, 76, 100, 208, 208.2, 208.4, 209, 300, 400, 562, 562.55, 563, 568, 600, 1000,
  ];

  it('reads flow as turnover', () => {
    const readings = read('filter');
    expect(value(readings, 'Flow')).toEqual({
      label: 'Flow',
      value: '160 L/h',
      note: '4.0 × tank volume/h',
    });
    expect(value(read('filter', base, 'imperial'), 'Flow').value).toBe('42 GPH');
  });

  it('reads what a clogged filter delivers, and its rating only where it is judged for the tank', () => {
    const clog = (state: SimulationState): SimulationState =>
      produce(state, (draft) => void (draft.equipment.filter.debris = ofFood(5)));
    const flow = (state: SimulationState): number => parseInt(value(read('filter', state), 'Flow').value);
    const clogged = clog(base);
    expect(flow(clogged)).toBeLessThan(flow(base) / 2);
    expect(flow(clogged)).toBe(Math.round(READINGS.filter_flow.read(clogged)));
    expect(value(read('filter', clogged), 'Flow').note).toBe(turnover(READINGS.filter_flow.read(clogged), clogged.resources.water));

    const big = createSimulation({ tankCapacity: 400 });
    expect(hint('filter', clogged)).toBeNull();
    expect(hint('filter', clog(big))).toEqual(hint('filter', big));
  });

  it('reads the media by the share of the tank’s bacteria they hold', () => {
    const housed: SimulationState = {
      ...base,
      resources: { ...base.resources, surfaceComammox: 20, bedNob: 20, mediaComammox: 100, mediaNob: 60 },
    };
    expect(value(read('filter', housed), 'Media surface').note).toBe('80 % of the tank’s bacteria live on it');
    expect(value(read('filter'), 'Media surface').note).toBe('no bacteria on it yet');
  });

  it('stops claiming flow and says what becomes of the media once it is switched off', () => {
    const off: SimulationState = {
      ...base,
      resources: { ...base.resources, mediaComammox: 100, mediaNob: 50 },
      equipment: { ...base.equipment, filter: { ...base.equipment.filter, enabled: false } },
    };
    const readings = read('filter', off);
    expect(value(readings, 'Flow').value).toBe('none');
    expect(value(readings, 'Media surface').note).toBe('no water reaches it, and its bacteria are suffocating');
    expect(hint('filter', off)).toEqual({
      text: 'While the filter is off its media runs out of oxygen: the bacteria on it stop working, and slowly die back.',
      tone: 'muted',
    });
  });

  it('suffocates no bacteria on media that never held any', () => {
    const off: SimulationState = {
      ...base,
      equipment: { ...base.equipment, filter: { ...base.equipment.filter, enabled: false } },
    };
    expect(value(read('filter', off), 'Media surface').note).toBe('no water reaches it');
    expect(hint('filter', off)).toBeNull();
  });

  it('warns when the filter is rated below the tank it is in, and by how much', () => {
    const big = createSimulation({ tankCapacity: 400 });
    expect(hint('filter', big)).toEqual({
      text: 'Undersized for this tank — at best 300 L/h against the 1600 L/h a 4 × turnover here would take.',
      tone: 'warn',
    });
    expect(hint('filter', big, 'imperial')?.text).toContain('79 GPH against the 423 GPH');
    expect(hint('filter', base)).toBeNull();
  });

  it('states the sizing gap in flow, so a tank low on water is not read as over-filtered', () => {
    const boundary = createSimulation({ tankCapacity: 76 });
    const low: SimulationState = {
      ...boundary,
      resources: { ...boundary.resources, water: 60 },
    };

    expect(hint('filter', boundary)).toEqual({
      text: 'Undersized for this tank — at best 300 L/h against the 304 L/h a 4 × turnover here would take.',
      tone: 'warn',
    });
    expect(hint('filter', low)).toEqual(hint('filter', boundary));
  });

  it('warns about the roster before the rating when a filter is over both', () => {
    const overRated = createSimulation({
      tankCapacity: 209,
      filter: { enabled: true, type: 'hob' },
    });
    const stocked = applyAction(overRated, { type: 'addFish', species: 'betta' }).state;

    expect(hint('filter', overRated)?.text).toContain('Undersized');
    expect(hint('filter', stocked)).toEqual({
      text: 'Too much current for Betta — 6.0 × tank volume/h against its 5 ×.',
      tone: 'warn',
    });
  });

  it('says nothing about sizing while the filter still delivers its class’s turnover', () => {
    const atRating = createSimulation({ tankCapacity: 75 });
    const pastRating = createSimulation({
      tankCapacity: 208.2,
      filter: { enabled: true, type: 'hob' },
    });

    expect(hint('filter', atRating)).toBeNull();
    expect(hint('filter', pastRating)).toBeNull();
  });

  it('warns exactly where a class’s cap bites, never on a gap its figures agree on', () => {
    for (const units of UNITS) {
      for (const type of FILTER_TYPES) {
        const spec = FILTER_SPECS[type];
        const warned: number[] = [];

        for (const tankCapacity of SIZING_SWEEP) {
          const state = createSimulation({ tankCapacity, filter: { enabled: true, type } });
          const warning = hint('filter', state, units);
          if (warning === null) continue;

          const [, delivers, wants] =
            /at best (\d+ (?:L\/h|GPH)) against the (\d+ (?:L\/h|GPH))/.exec(warning.text) ?? [];
          expect(delivers).toBeDefined();
          expect(parseInt(delivers!)).toBeLessThan(parseInt(wants!));
          expect(value(read('filter', state, units), 'Flow').value).toBe(delivers);
          warned.push(tankCapacity);
        }

        const bites = SIZING_SWEEP.filter((c) => c > spec.maxFlowLph / spec.targetTurnover);
        expect(warned).toEqual(bites);
      }
    }
  });

  it('never calls a filter with no cap undersized, however big the tank', () => {
    for (const units of UNITS) {
      for (const tankCapacity of [...SIZING_SWEEP, 5000, 50000]) {
        const sump = createSimulation({ tankCapacity, filter: { enabled: true, type: 'sump' } });
        expect(hint('filter', sump, units)).toBeNull();
      }
    }
  });

  it('never renders away the excess it is warning about', () => {
    const water = 40;
    const { maxTurnover } = FISH_SPECIES_DATA.betta;
    const tank = createSimulation({ tankCapacity: water, filter: { enabled: true, type: 'canister' } });
    const stocked = applyAction(tank, { type: 'addFish', species: 'betta' }).state;
    const at = (rate: number): SimulationState => ({
      ...stocked,
      resources: { ...stocked.resources, flow: rate * water, water },
    });

    expect(hint('filter', at(maxTurnover))).toBeNull();

    for (const over of [0.001, 0.01, 0.05, 0.2, 1, 3]) {
      const warning = hint('filter', at(maxTurnover + over));
      expect(warning).not.toBeNull();

      const shown = Number(/— ([\d.]+) ×/.exec(warning?.text ?? '')?.[1]);
      expect(shown).toBeGreaterThan(maxTurnover);
    }
  });

  it('speaks up on exactly the currents the engine charges the fish for', () => {
    const water = 40;
    const { maxTurnover } = FISH_SPECIES_DATA.neon_tetra;
    const tank = createSimulation({
      tankCapacity: water,
      filter: { enabled: true, type: 'canister' },
    });
    const stocked = applyAction(tank, { type: 'addFish', species: 'neon_tetra' }).state;
    const rates = [-2, -0.05, 0, 0.05, 2, 30].map((over) => maxTurnover + over);

    for (const rate of rates) {
      const state: SimulationState = {
        ...stocked,
        resources: { ...stocked.resources, flow: rate * water, water },
      };
      const fish = state.fish[0];
      if (fish === undefined) throw new Error('the tetra did not stock');

      const { breakdown } = computeFishVitality(
        fish,
        readHourAhead(state, DEFAULT_CONFIG).fish[0].hour,
        state.resources,
        state.plants,
        water,
        state.tank.capacity,
        DEFAULT_CONFIG.livestock
      );
      const charged = breakdown.stressors.find((s) => s.key === 'flow')?.amount ?? 0;
      const warning = hint('filter', state);
      const shown = Number(/— ([\d.]+) ×/.exec(warning?.text ?? '')?.[1]);

      expect(warning?.text.startsWith('Too much current') ?? false).toBe(charged > 0);
      if (charged > 0) expect(shown).toBeGreaterThanOrEqual(rate);
    }
  });

  it('leaves a tank sitting exactly on a tolerance alone, however the division rounds', () => {
    const { maxTurnover } = FISH_SPECIES_DATA.guppy;
    const tank = createSimulation({ tankCapacity: 300, filter: { enabled: true, type: 'sump' } });
    const stocked = applyAction(tank, { type: 'addFish', species: 'guppy' }).state;

    for (const water of [200.4, 200.9, 201.4]) {
      const flow = maxTurnover * water;
      expect(flow / water).not.toBe(maxTurnover);

      expect(
        hint('filter', { ...stocked, resources: { ...stocked.resources, flow, water } })
      ).toBeNull();
    }
  });

  it('reads the current against the water left, not the tank it was filled to', () => {
    const brisk = createSimulation({ tankCapacity: 40, filter: { enabled: true, type: 'canister' } });
    const stocked = applyAction(brisk, { type: 'addFish', species: 'neon_tetra' }).state;
    const evaporated: SimulationState = {
      ...stocked,
      resources: { ...stocked.resources, water: 30 },
    };

    expect(hint('filter', stocked)).toBeNull();
    expect(hint('filter', evaporated)).toEqual({
      text: 'Too much current for Neon Tetra — 10.7 × tank volume/h against its 10 ×.',
      tone: 'warn',
    });
  });

  it('takes the current warning when it is the only thing moving the water', () => {
    const brisk = createSimulation({ tankCapacity: 40, filter: { enabled: true, type: 'canister' } });
    const stocked = applyAction(brisk, { type: 'addFish', species: 'betta' }).state;

    expect(hint('filter', stocked)).toEqual({
      text: 'Too much current for Betta — 8.0 × tank volume/h against its 5 ×.',
      tone: 'warn',
    });
  });

  it('leaves the current warning to the powerhead once one is running', () => {
    const brisk = createSimulation({
      tankCapacity: 40,
      filter: { enabled: true, type: 'canister' },
      powerhead: { enabled: true, flowRateGPH: 240 },
    });
    const stocked = applyAction(brisk, { type: 'addFish', species: 'betta' }).state;

    expect(hint('filter', stocked)).toBeNull();
    expect(hint('powerhead', stocked)?.tone).toBe('warn');
  });
});

describe('light readings', () => {
  it('reports the fixture’s output for the current hour', () => {
    let lit = base;
    for (let i = 0; i < 9; i++) lit = tick(lit, DEFAULT_CONFIG);
    expect(value(read('light', lit), 'Output now')).toEqual({
      label: 'Output now',
      value: '50 PAR',
      note: 'lit until 18:00',
    });
    expect(value(read('light'), 'Output now')).toEqual({
      label: 'Output now',
      value: '0 PAR',
      note: 'next on at 08:00',
    });
  });

  it('reports what survives the water column, and how deep it had to go', () => {
    let lit = base;
    for (let i = 0; i < 9; i++) lit = tick(lit, DEFAULT_CONFIG);
    const surface = Number(value(read('light', lit), 'Output now').value.split(' ')[0]);
    const substrate = value(read('light', lit), 'At substrate');
    const reading = Number(substrate.value.split(' ')[0]);
    expect(reading).toBeLessThan(surface);
    expect(reading).toBe(Math.round(lit.resources.light));
    expect(substrate.note).toBe('through 27 cm of water');
  });

  it('offers what the fixture would land rather than reading it as current', () => {
    let lit = base;
    for (let i = 0; i < 9; i++) lit = tick(lit, DEFAULT_CONFIG);
    const running = value(read('light', lit), 'At substrate').value;

    const dark = value(read('light'), 'At substrate');
    expect(dark.value).toBe('0 PAR');
    expect(dark.note).toBe(`would land ${running} through 27 cm of water`);
  });

  it('lands the same fixture harder on a shallow tank than a deep one', () => {
    const atSubstrate = (capacity: number): number => {
      let state = createSimulation({ tankCapacity: capacity });
      for (let i = 0; i < 9; i++) state = tick(state, DEFAULT_CONFIG);
      return Number(value(read('light', state), 'At substrate').value.split(' ')[0]);
    };

    expect(atSubstrate(20)).toBeGreaterThan(atSubstrate(300));
  });

  it('says a round-the-clock photoperiod is on all day, not on until it started', () => {
    const always: SimulationState = {
      ...base,
      equipment: {
        ...base.equipment,
        light: { ...base.equipment.light, schedule: { startHour: 8, duration: 24 } },
      },
    };
    expect(value(read('light', always), 'Output now').note).toBe('lit all day');
  });

  it('does not read a lit fixture against a dark substrate before the first tick', () => {
    const fresh = createSimulation({
      tankCapacity: 40,
      light: { enabled: true, par: 90, schedule: { startHour: 0, duration: 24 } },
    });

    expect(value(read('light', fresh), 'Output now').value).toBe('90 PAR');
    const landed = calculateParAtDepth(90, calculateTankHeight(40), DEFAULT_CONFIG.optics.waterAttenuationPerCm);
    expect(value(read('light', fresh), 'At substrate')).toEqual({
      label: 'At substrate',
      value: `${Math.round(landed)} PAR`,
      note: 'through 27 cm of water',
    });
  });
});

describe('auto doser readings', () => {
  const dosing: SimulationState = {
    ...base,
    equipment: {
      ...base.equipment,
      autoDoser: { ...base.equipment.autoDoser, enabled: true },
    },
  };

  it('counts the hours to the next dose', () => {
    expect(value(read('autoDoser', dosing), 'Next dose')).toEqual({
      label: 'Next dose',
      value: '08:00',
      note: 'in 8 h',
    });
  });

  it('says it has already run once the engine has dosed today', () => {
    let dosed = dosing;
    for (let i = 0; i < 10; i++) dosed = tick(dosed, DEFAULT_CONFIG);
    expect(dosed.equipment.autoDoser.dosedToday).toBe(true);
    expect(value(read('autoDoser', dosed), 'Next dose').note).toBe('dosed today');
  });

  it('counts a full day, not this hour, from a midnight dose at the first hour', () => {
    const midnight = {
      ...dosing,
      equipment: { ...dosing.equipment, autoDoser: { ...dosing.equipment.autoDoser, startHour: 0 } },
    };
    expect(value(read('autoDoser', midnight), 'Next dose').note).toBe('in 24 h');
  });

  it('offers what it would do while off', () => {
    expect(value(read('autoDoser'), 'Next dose')).toEqual({
      label: 'Next dose',
      value: 'off',
      note: 'would dose at 08:00',
    });
  });
});

describe('auto feeder readings', () => {
  const feeding = (startHour: number, ticks: number): SimulationState => {
    let state: SimulationState = {
      ...base,
      equipment: { ...base.equipment, autoFeeder: { ...base.equipment.autoFeeder, enabled: true, startHour } },
    };
    for (let i = 0; i < ticks; i++) state = tick(state, DEFAULT_CONFIG);
    return state;
  };
  const next = (state: SimulationState): string | undefined => value(read('autoFeeder', state), 'Next feeding').note;

  it('counts the hours to the next tick that feeds', () => {
    expect(next(feeding(9, 0))).toBe('in 9 h');
    expect(next(feeding(9, 8))).toBe('in 1 h');
  });

  it('counts a full day once the feeding hour has run, and from midnight at the first hour', () => {
    expect(next(feeding(9, 9))).toBe('in 24 h');
    expect(next(feeding(0, 0))).toBe('in 24 h');
  });
});

describe('air pump readings', () => {
  it('credits an air-driven filter for the air the pump is not providing', () => {
    expect(base.equipment.airPump.enabled).toBe(false);
    expect(value(read('airPump'), 'Through the water')).toEqual({
      label: 'Through the water',
      value: '60 L/h',
      note: 'counting the air-driven filter',
    });
  });

  it('reads the engine’s air output and the flow it adds, in the reader’s units', () => {
    expect(value(read('airPump', enabled('airPump')), 'Air output')).toEqual({
      label: 'Air output',
      value: '60 L/h',
      note: '+6 L/h of flow',
    });
    expect(value(read('airPump', enabled('airPump'), 'imperial'), 'Air output')).toEqual({
      label: 'Air output',
      value: '16 GPH',
      note: '+2 GPH of flow',
    });
  });

  it('offers what it would move while off', () => {
    expect(value(read('airPump'), 'Air output')).toEqual({
      label: 'Air output',
      value: 'none',
      note: 'would move 60 L/h',
    });
  });

  it('rounds the cap rather than printing its floating-point tail', () => {
    const huge: SimulationState = {
      ...enabled('airPump'),
      tank: { ...base.tank, capacity: 1000 },
    };
    expect(value(read('airPump', huge), 'Air output').value).toBe('400 L/h');
  });

  it('warns once the tank outgrows what one air stone can aerate', () => {
    const over = (capacity: number): SimulationState => ({
      ...enabled('airPump'),
      tank: { ...base.tank, capacity },
    });

    expect(isAirPumpUndersized(401)).toBe(true);
    expect(hint('airPump', over(401))).toEqual({
      text: 'Past what one air stone can aerate — this tank needs more.',
      tone: 'warn',
    });

    expect(isAirPumpUndersized(400)).toBe(false);
    expect(hint('airPump', over(400))?.tone).toBe('muted');
    const off: SimulationState = { ...base, tank: { ...base.tank, capacity: 401 } };
    expect(hint('airPump', off)?.tone).toBe('muted');
  });

  it('answers for the current it adds rather than leaving the filter to', () => {
    const cube: SimulationConfig = { tankCapacity: 20, filter: { enabled: true, type: 'sponge' } };
    const evaporate = (tank: SimulationState): SimulationState => {
      const { state } = applyAction(tank, { type: 'addFish', species: 'betta' });
      return { ...state, resources: { ...state.resources, water: 17 } };
    };

    const pumped = evaporate(createSimulation({ ...cube, airPump: { enabled: true } }));
    expect(hint('airPump', pumped)).toEqual({
      text: 'Too much current for Betta — 5.1 × tank volume/h against its 5 ×.',
      tone: 'warn',
    });
    expect(hint('filter', pumped)).toBeNull();

    const sponge = evaporate(createSimulation(cube));
    expect(pumped.resources.flow - sponge.resources.flow).toBe(getAirPumpFlow(20));
    expect(hint('filter', sponge)).toBeNull();
    expect(hint('airPump', sponge)?.tone).toBe('muted');
  });

  it('leaves the current warning to the powerhead, the way the filter does', () => {
    const stacked = applyAction(
      createSimulation({
        tankCapacity: 40,
        filter: { enabled: true, type: 'canister' },
        powerhead: { enabled: true, flowRateGPH: 240 },
        airPump: { enabled: true },
      }),
      { type: 'addFish', species: 'betta' }
    ).state;

    expect(hint('powerhead', stacked)?.tone).toBe('warn');
    expect(hint('airPump', stacked)?.tone).toBe('muted');
    expect(hint('filter', stacked)).toBeNull();
  });

  it('says the fish are straining before it says one stone is not enough', () => {
    const both = applyAction(
      createSimulation({
        tankCapacity: 500,
        filter: { enabled: true, type: 'sump' },
        airPump: { enabled: true },
      }),
      { type: 'addFish', species: 'betta' }
    ).state;

    expect(isAirPumpUndersized(both.tank.capacity)).toBe(true);
    expect(hint('airPump', both)).toEqual({
      text: 'Too much current for Betta — 10.1 × tank volume/h against its 5 ×.',
      tone: 'warn',
    });
  });
});

describe('ATO readings', () => {
  it('reads the level against capacity and the threshold it acts on', () => {
    const readings = read('ato');
    expect(value(readings, 'Water level')).toEqual({
      label: 'Water level',
      value: '100 %',
      note: '40.0 L of 40 L',
    });
    expect(value(readings, 'Tops off below')).toEqual({
      label: 'Tops off below',
      value: '99 %',
      note: 'refills to full in one hour',
    });
  });

  it('falls with the water it is watching', () => {
    const low: SimulationState = { ...base, resources: { ...base.resources, water: 38 } };
    expect(value(read('ato', low), 'Water level')).toEqual({
      label: 'Water level',
      value: '95 %',
      note: '38.0 L of 40 L',
    });
  });
});

describe('CO₂ injector readings', () => {
  it('says it is off rather than merely not injecting', () => {
    expect(base.equipment.co2Generator.enabled).toBe(false);
    expect(value(read('co2Generator'), 'Injecting')).toEqual({
      label: 'Injecting',
      value: 'off',
      note: 'would run 07:00–17:00',
    });
  });

  it('counts down to the next window while it waits', () => {
    expect(value(read('co2Generator', enabled('co2Generator')), 'Injecting')).toEqual({
      label: 'Injecting',
      value: 'no',
      note: 'next at 07:00',
    });
  });

  it('names the end of the window while it runs', () => {
    let injecting = enabled('co2Generator');
    for (let i = 0; i < 8; i++) injecting = tick(injecting, DEFAULT_CONFIG);
    expect(value(read('co2Generator', injecting), 'Injecting')).toEqual({
      label: 'Injecting',
      value: 'yes',
      note: 'until 17:00',
    });
  });
});

describe('powerhead readings', () => {
  const running: SimulationState = createSimulation({
    tankCapacity: 40,
    powerhead: { enabled: true, flowRateGPH: 400 },
  });

  it('separates the tank’s whole circulation from this device’s share', () => {
    const readings = read('powerhead', running);
    expect(value(readings, 'Tank circulation')).toEqual({
      label: 'Tank circulation',
      value: '1674 L/h',
      note: '41.9 × tank volume/h',
    });
    expect(value(readings, 'This powerhead')).toEqual({
      label: 'This powerhead',
      value: '1514 L/h',
      note: '37.9 × tank volume/h',
    });
  });

  it('reads both figures in GPH under imperial — the list row’s units', () => {
    const readings = read('powerhead', running, 'imperial');
    expect(value(readings, 'Tank circulation').value).toBe('442 GPH');
    expect(value(readings, 'This powerhead').value).toBe('400 GPH');
  });

  it('offers what it would add while off', () => {
    expect(value(read('powerhead'), 'This powerhead')).toEqual({
      label: 'This powerhead',
      value: 'off',
      note: 'would add 1514 L/h',
    });
  });

  it('declines to divide by a tank with no water in it', () => {
    const drained: SimulationState = { ...running, resources: { ...running.resources, water: 0 } };
    expect(value(read('powerhead', drained), 'Tank circulation').note).toBe('—');
  });

  it('says nothing beyond what it is for while the roster can take the current', () => {
    const gentle = applyAction(createSimulation({ tankCapacity: 300 }), {
      type: 'addFish',
      species: 'neon_tetra',
    }).state;
    expect(hint('powerhead', gentle)).toEqual({
      text: 'Extra circulation and gas exchange on top of the filter.',
      tone: 'muted',
    });
    expect(hint('powerhead', running)?.tone).toBe('muted');
  });

  it('quotes the panel’s own reading back, at every level the water can sit at', () => {
    const brisk = createSimulation({
      tankCapacity: 40,
      filter: { enabled: true, type: 'canister' },
      powerhead: { enabled: true, flowRateGPH: 240 },
    });
    const stocked = applyAction(brisk, { type: 'addFish', species: 'neon_tetra' }).state;
    let warned = 0;

    for (let tenths = 250; tenths <= 400; tenths++) {
      const water = tenths / 10;
      const state: SimulationState = { ...stocked, resources: { ...stocked.resources, water } };
      const warning = hint('powerhead', state);
      if (warning?.tone !== 'warn') continue;

      const quoted = /— (.+ × tank volume\/h)/.exec(warning.text)?.[1];
      expect(read('powerhead', state).map((r) => r.note)).toContain(quoted);
      warned++;
    }

    expect(warned).toBeGreaterThan(0);
  });

  it('warns once a fish in the tank cannot take the current, naming the tightest', () => {
    const stocked = ['guppy' as const, 'neon_tetra' as const].reduce(
      (state, species) => applyAction(state, { type: 'addFish', species }).state,
      running
    );
    expect(hint('powerhead', stocked)).toEqual({
      text: 'Too much current for Neon Tetra — 41.9 × tank volume/h against its 10 ×.',
      tone: 'warn',
    });
  });

  it('does not take the blame for a current it is switched off for', () => {
    const filterOnly = createSimulation({
      tankCapacity: 40,
      filter: { enabled: true, type: 'canister' },
    });
    const stocked = applyAction(filterOnly, { type: 'addFish', species: 'betta' }).state;

    expect(hint('powerhead', stocked)?.tone).toBe('muted');
    expect(hint('filter', stocked)?.tone).toBe('warn');
  });
});

describe('biofilter readings', () => {
  const cycled: SimulationState = colonised(createSimulation({ tankCapacity: 40 }));

  it('reads the same colonies the Water section’s Bacteria card does', () => {
    const readout = bacteriaReadout(cycled, DEFAULT_CONFIG, readHourAhead(cycled, DEFAULT_CONFIG));
    const readings = read('biofilter', cycled);
    expect(readout.aob.count).toBeGreaterThan(0);
    expect(value(readings, 'AOB · ammonia → nitrite').value).toBe(
      `${colonyCount(readout.aob.count)} / ${colonyCount(readout.aob.ceiling)}`
    );
    expect(value(readings, 'NOB · nitrite → nitrate').value).toBe(
      `${colonyCount(readout.nob.count)} / ${colonyCount(readout.nob.ceiling)}`
    );
  });

  it('leads with the cycle and backs it with the reading behind it', () => {
    let fresh = createSimulation({ tankCapacity: 40, substrate: { type: 'aqua_soil' } });
    for (let hour = 0; hour < 24 * 5; hour++) fresh = tick(fresh, DEFAULT_CONFIG);
    expect(value(read('biofilter', fresh), 'Cycle')).toEqual({
      label: 'Cycle',
      value: 'uncycled',
      note: 'ammonia still climbing',
    });
    expect(value(read('biofilter', cycled), 'Cycle')).toEqual({
      label: 'Cycle',
      value: 'cycled',
      note: 'free NH₃ and NO₂ held below harm, both stages keeping up',
    });
  });

  it('blames the colonies, not the toxins, when both toxins are below harm', () => {
    const starved = colonised(createSimulation({ tankCapacity: 40 }), 1e-15);
    const readout = bacteriaReadout(starved, DEFAULT_CONFIG, readHourAhead(starved, DEFAULT_CONFIG));

    expect(readout.cycled).toBe(false);
    expect(readout.underEdge).toBe(true);
    expect(value(read('biofilter', starved), 'Cycle')).toEqual({
      label: 'Cycle',
      value: 'uncycled',
      note: 'colonies too small to hold a feeding',
    });
  });

  it('keeps share of ceiling as the colonies’ own secondary figure', () => {
    const readings = read('biofilter', cycled);
    const readout = bacteriaReadout(cycled, DEFAULT_CONFIG, readHourAhead(cycled, DEFAULT_CONFIG));

    expect(value(readings, 'AOB · ammonia → nitrite').note).toBe(
      `${Math.round(readout.aob.pct)} % of ceiling · ${Math.round((readout.aob.onMedia / readout.aob.count) * 100)} % on the media`
    );
    expect(value(readings, 'NOB · nitrite → nitrate').note).toBe(
      `${Math.round(readout.nob.pct)} % of ceiling · ${Math.round((readout.nob.onMedia / readout.nob.count) * 100)} % on the media`
    );
  });

  it('has nothing to configure, and says so', () => {
    expect(hint('biofilter', base)?.text).toMatch(/nothing to set here/);
  });
});

describe('deviceHint', () => {
  it('adds one sentence to the devices whose figures do not speak for themselves', () => {
    const ids = ['light', 'airPump', 'ato', 'co2Generator', 'powerhead', 'autoDoser'] as const;
    for (const id of ids) {
      expect(hint(id, base)).toEqual({
        text: expect.stringMatching(/\.$/),
        tone: 'muted',
      });
    }
    expect(hint('heater', base)).toBeNull();
    expect(hint('filter', base)).toBeNull();
  });

  it('quotes the engine’s own rate for the devices that have one', () => {
    const { bubbleRate } = base.equipment.co2Generator;
    expect(hint('co2Generator', base)?.text).toBe(
      `${formatCo2Rate(bubbleRate, base.resources.water)} while injecting.`
    );
    expect(hint('autoDoser', base)?.text).toMatch(
      /^Each dose adds \+[\d.]+ NO₃ · \+[\d.]+ PO₄ · \+[\d.]+ K · \+[\d.]+ Fe ppm\.$/
    );
  });

  it('weighs the feeder’s ration against what the fish burn in the water they are in', () => {
    const warm = applyAction(base, { type: 'addFish', species: 'neon_tetra' }).state;
    const cold = { ...warm, resources: { ...warm.resources, temperature: warm.resources.temperature - 10 } };
    const need = readHourAhead(cold, DEFAULT_CONFIG).upkeepFood!;
    const multiple = cold.equipment.autoFeeder.amount / need;

    expect(need).toBeLessThan(readHourAhead(warm, DEFAULT_CONFIG).upkeepFood!);
    expect(hint('autoFeeder', cold)?.text).toContain(`is ${multiple.toFixed(1)}× what pays the fish's upkeep`);
  });

  it('asks for a richer food, as the feed verb does, when no amount of the recipe pays the upkeep', () => {
    const stocked = applyAction(base, { type: 'addFish', species: 'neon_tetra' }).state;
    const config = withTunable(DEFAULT_CONFIG, 'nutrients.foodMineralContent.phosphate', 0);
    const ahead = readHourAhead(stocked, config);

    expect(ahead.upkeepFood).toBeNull();
    expect(deviceHint('autoFeeder', { state: stocked, config, ahead, units: 'metric' })?.text).toMatch(/richer food/);
  });

  it('says how far the fish’s digestion has slowed for want of oxygen, and nothing of it in good water', () => {
    expect(hint('autoFeeder', base)?.text).toMatch(/^No fish to eat it/);
    const stocked = applyAction(base, { type: 'addFish', species: 'neon_tetra' }).state;
    const short = readHourAhead(stocked, DEFAULT_CONFIG);
    const gasping = { ...short, fish: short.fish.map((fish) => ({ ...fish, hour: { ...fish.hour, pace: { ...fish.hour.pace, omega: 0.4 } } })) };

    expect(hint('autoFeeder', stocked)?.text).not.toMatch(/oxygen/);
    expect(deviceHint('autoFeeder', { state: stocked, config: DEFAULT_CONFIG, ahead: gasping, units: 'metric' })?.text).toMatch(
      /^Short of oxygen, the fish digest at 40 % of their pace/
    );
  });
});

describe('turnover', () => {
  it('reads flow against the water it is actually moving', () => {
    expect(turnover(160, 40)).toBe('4.0 × tank volume/h');
    expect(turnoverShort(160, 40)).toBe('4.0×/h');
  });

  it('says nothing rather than dividing by a tank with no water in it', () => {
    expect(turnover(160, 0)).toBe('—');
    expect(turnoverShort(160, 0)).toBe('—');
    expect(turnoverShort(160, -1)).toBe('—');
  });
});
