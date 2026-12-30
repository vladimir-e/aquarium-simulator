import { describe, it, expect } from 'vitest';
import { produce } from 'immer';
import {
  gasReadings,
  ammoniaScale,
  readingAt,
  trackAt,
  waterReadings,
  type GasReading,
  type WaterReading,
} from './water';
import {
  ammoniaAlertLine,
  checkAlerts,
} from '../../simulation/alerts/index.js';
import { DEFAULT_CONFIG, type TunableConfig } from '../../simulation/config/index.js';
import { CO2_EDGE,
  NITRATE_EDGE,
  NITRITE_EDGE,
  OXYGEN_COMFORT,
  OXYGEN_EDGE,
} from '../../simulation/livestock/tolerance.js';
import { applyAction, createSimulation, type SimulationState } from '../../simulation/index.js';
import { getKhMass, getMassFromPpm } from '../../simulation/resources/index.js';
import { nutrientReadings, type NutrientReading } from './flora';
import { withStores } from '../../simulation/tests/plant.js';

function tank(): SimulationState {
  return createSimulation({ tankCapacity: 200 });
}

function nitrateOf(state: SimulationState, config = DEFAULT_CONFIG): NutrientReading {
  return nutrientReadings(state, config).find((n) => n.key === 'nitrate')!;
}

function readings(state: SimulationState, config = DEFAULT_CONFIG): WaterReading[] {
  return waterReadings(state, config, 'metric', nitrateOf(state, config));
}

function byKey(state: SimulationState, key: string): WaterReading {
  const reading = readings(state).find((r) => r.key === key);
  if (!reading) throw new Error(`no reading for ${key}`);
  return reading;
}

describe('readingAt', () => {
  it('places a value along its own scale', () => {
    expect(readingAt('temperature', 25)).toBeCloseTo(0.5, 5);
    expect(readingAt('level', 100)).toBe(1);
    expect(readingAt('nitrate', 50)).toBeCloseTo(0.5, 5);
  });

  it('clamps readings that run off either end', () => {
    expect(readingAt('temperature', 60)).toBe(1);
    expect(readingAt('temperature', 0)).toBe(0);
  });
});

describe('display scales', () => {
  it('keeps every alert threshold on the track it belongs to', () => {
    expect(readingAt('nitrite', NITRITE_EDGE)).toBeLessThan(1);
    expect(readingAt('nitrate', NITRATE_EDGE)).toBeLessThan(1);
    for (const line of [0.05, 0.3, 3, 45]) {
      expect(trackAt(ammoniaScale(line), line)).toBeLessThan(1);
    }
  });

  it('stretches the ammonia track with its line, from a fixed floor', () => {
    expect(ammoniaScale(0.01)).toEqual(ammoniaScale(0.02));
    expect(ammoniaScale(90)[1]).toBeCloseTo(ammoniaScale(45)[1] * 2, 10);
  });

  it('keeps the ammonia line on the track on a soft, acid tank', () => {
    const state = tank();
    state.resources.co2 = 40;
    state.resources.kh = getKhMass(0.5, state.resources.water);
    const line = ammoniaAlertLine(state);
    const reading = byKey(state, 'ammonia');
    expect(line).toBeGreaterThan(ammoniaScale(0)[1]);
    expect(reading.band?.to).toBeLessThan(1);
    expect(reading.band?.to).toBeCloseTo(trackAt(reading.scale, line), 10);
  });
});

describe('waterReadings', () => {
  it('reads level as a percentage of capacity and the toxins as ppm', () => {
    const state = tank();
    state.resources.water = 150;
    state.resources.ammonia = 150 * 0.4;
    expect(byKey(state, 'level').value).toBeCloseTo(75, 5);
    expect(byKey(state, 'ammonia').value).toBeCloseTo(0.4, 5);
  });

  it('prints a dash, unplaced and quiet, for what a dry tank has no water to hold', () => {
    const dry = tank();
    dry.resources.water = 0;
    for (const { key, text, fill, status } of readings(dry)) {
      if (key === 'temperature' || key === 'level') continue;
      expect([key, text, fill, status]).toEqual([key, '—', null, 'neutral']);
    }
    expect(gasReadings(dry, DEFAULT_CONFIG).map(({ text, status }) => [text, status])).toEqual([['—', 'neutral'], ['—', 'neutral']]);
  });

  it('returns the eight readings in reading order', () => {
    expect(readings(tank()).map((r) => r.key)).toEqual([
      'temperature',
      'ph',
      'kh',
      'gh',
      'level',
      'ammonia',
      'nitrite',
      'nitrate',
    ]);
  });

  it('bands the toxins at the engine thresholds and leaves temp and pH unbanded', () => {
    const state = tank();
    expect(byKey(state, 'ammonia').band).toEqual({
      from: 0,
      to: trackAt(byKey(state, 'ammonia').scale, ammoniaAlertLine(state)),
    });
    expect(byKey(state, 'nitrate').band).toEqual({ from: 0, to: readingAt('nitrate', NITRATE_EDGE) });
    expect(byKey(state, 'temperature').band).toBeNull();
    expect(byKey(state, 'ph').band).toBeNull();
  });

  it('reads nitrate as the one reading the plant food is: ink inside its band, coral past it, whatever the plants’ stores', () => {
    const planted = applyAction(tank(), { type: 'addPlant', species: 'anubias' }).state;
    const holding = (ppm: number, fill = 1): SimulationState =>
      produce(planted, (draft) => {
        draft.resources.nitrate = getMassFromPpm(ppm, draft.resources.water);
        draft.plants = draft.plants.map((plant) => withStores(plant, fill));
      });
    const at = (ppm: number, fill?: number): WaterReading => byKey(holding(ppm, fill), 'nitrate');

    expect(at(0).band).toEqual({ from: readingAt('nitrate', 0), to: readingAt('nitrate', NITRATE_EDGE) });
    for (const ppm of [0, 5, NITRATE_EDGE + 1]) {
      expect(at(ppm).status).toBe(nitrateOf(holding(ppm)).status);
    }
    expect(at(0).status).toBe('ok');
    expect(at(0, 0).status).toBe('ok');
    expect(at(5).status).toBe('ok');
    expect(at(NITRATE_EDGE + 1).status).toBe('alert');
  });

  it('takes its status from the engine line, never from the scale', () => {
    const state = tank();
    state.resources.ammonia = state.resources.water * ammoniaAlertLine(state) * 1.1;
    expect(byKey(state, 'ammonia').status).toBe('alert');
    expect(byKey(state, 'ph').status).toBe('neutral');
  });

  it('alerts on the level exactly where its alert fires, wherever the line is tuned', () => {
    for (const line of [30, 50, 70]) {
      const config: TunableConfig = {
        ...DEFAULT_CONFIG,
        livestock: { ...DEFAULT_CONFIG.livestock, waterLevelStressThreshold: line },
      };
      for (const percent of [line - 1, line, line + 1]) {
        const state = tank();
        state.resources.water = (percent / 100) * state.tank.capacity;
        const level = readings(state, config).find((r) => r.key === 'level')!;

        expect(level.status === 'alert').toBe(checkAlerts(state, config).alertState.waterLevelCritical);
      }
    }
  });

  it('shows the reading in the reader’s units without moving it on the track', () => {
    const state = tank();
    state.resources.temperature = 25;
    const metric = readings(state)[0];
    const imperial = waterReadings(state, DEFAULT_CONFIG, 'imperial', nitrateOf(state))[0];
    expect(metric.text).toBe('25.0');
    expect(imperial.text).toBe('77.0');
    expect(imperial.fill).toBeCloseTo(metric.fill!, 10);
  });
});

describe('gasReadings', () => {
  const gases = (oxygen: number, co2: number): GasReading[] =>
    gasReadings({ ...tank(), resources: { ...tank().resources, oxygen, co2 } }, DEFAULT_CONFIG);

  const gas = (oxygen: number, co2: number, key: 'oxygen' | 'co2'): GasReading => {
    const found = gases(oxygen, co2).find((g) => g.key === key);
    if (!found) throw new Error(`no reading for ${key}`);
    return found;
  };

  it('reads both gases off the engine in mg/L, in reading order', () => {
    const [oxygen, co2] = gases(7.25, 12.4);
    expect([oxygen.key, co2.key]).toEqual(['oxygen', 'co2']);
    expect(oxygen).toMatchObject({ name: 'O₂', value: 7.25, text: '7.3', unit: 'mg/L' });
    expect(co2).toMatchObject({ name: 'CO₂', value: 12.4, text: '12.4', unit: 'mg/L' });
  });

  it('calls oxygen low at the engine’s own alert threshold, and not before', () => {
    expect(gas(OXYGEN_EDGE * 0.99, 12, 'oxygen')).toMatchObject({ status: 'alert' });
    expect(gas(OXYGEN_EDGE, 12, 'oxygen')).toMatchObject({ status: 'neutral' });
    expect(gas((OXYGEN_EDGE + OXYGEN_COMFORT) / 2, 12, 'oxygen')).toMatchObject({ status: 'neutral' });
    expect(gas(OXYGEN_COMFORT, 12, 'oxygen')).toMatchObject({ status: 'ok' });
  });

  it('calls CO₂ high only past the threshold its alert fires on', () => {
    expect(gas(7, CO2_EDGE * 1.01, 'co2')).toMatchObject({ status: 'alert' });
    expect(gas(7, CO2_EDGE, 'co2')).toMatchObject({ status: 'neutral' });
  });
});
