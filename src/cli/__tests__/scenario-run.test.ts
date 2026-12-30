import { describe, it, expect } from 'vitest';
import { DEFAULT_CONFIG, type TunableConfig } from '../../simulation/config/index.js';
import type { SimulationState } from '../../simulation/state.js';
import { scheduledLightHistory } from '../../simulation/equipment/index.js';
import { READINGS } from '../scenarios/readings.js';
import { toJson } from '../scenarios/report.js';
import { keepTank, runScenario, sampleDays } from '../scenarios/run.js';
import { KEEPER_HOUR } from '../scenarios/keeper.js';
import { findSetup, type Setup } from '../scenarios/setups.js';
import { toCelsius } from '../units.js';

describe('sampleDays', () => {
  it('keeps the standard days up to the run and appends a non-standard last day', () => {
    expect(sampleDays(1)).toEqual([1]);
    expect(sampleDays(7)).toEqual([1, 7]);
    expect(sampleDays(10)).toEqual([1, 7, 10]);
    expect(sampleDays(300)).toEqual([1, 7, 30, 90, 300]);
    expect(sampleDays(365)).toEqual([1, 7, 30, 90, 300, 365]);
  });

  it('watches the days a one-off event shows in, as far as the run goes', () => {
    expect(sampleDays(40, [30])).toEqual([1, 7, 30, 31, 32, 33, 35, 37, 40]);
  });
});

describe('a filter left off', () => {
  const running = (hours: number, filterOff = { day: 1, hours: 3 }): boolean =>
    keepTank({ ...findSetup('nano'), filterOff }, { config: DEFAULT_CONFIG, untilTick: hours }).equipment.filter.enabled;

  it('stops at the keeper’s hour and starts again when its hours are up', () => {
    expect([19, 20, 22, 23].map((hour) => running(hour))).toEqual([true, false, false, true]);
  });
});

describe('a blackout', () => {
  it('leaves the light off from the keeper’s hour for its days', () => {
    const lit = (hours: number): boolean =>
      keepTank({ ...findSetup('nano'), blackout: { day: 1, days: 2 } }, { config: DEFAULT_CONFIG, untilTick: hours }).equipment.light.enabled;
    expect([19, 20, 67, 68].map(lit)).toEqual([true, false, false, true]);
  });
});

describe('a chore set for one day', () => {
  it('is done once, at the keeper’s hour of it, and watched from there', () => {
    const setup: Setup = {
      ...findSetup('nano'),
      schedule: [{ on: 2, action: { type: 'mediaSwap' } }],
    };
    const swapped = keepTank(setup, { config: DEFAULT_CONFIG, untilTick: 4 * 24 }).logs.filter(({ message }) =>
      String(message).includes('filter media')
    );
    expect(swapped.map(({ tick }) => tick)).toEqual([24 + KEEPER_HOUR]);
    expect(runScenario(setup, { days: 5, config: DEFAULT_CONFIG }).days).toEqual([1, 3, 4, 5]);
  });
});

describe('runScenario', () => {
  const result = runScenario(findSetup('nano'), { days: 2, config: DEFAULT_CONFIG, traceDay: 1 });

  it('samples each reading once per sample day', () => {
    expect(result.days).toEqual([1, 2]);
    for (const reading of READINGS) expect(result.cells[reading.id]).toHaveLength(2);
  });

  it('traces every hour of the traced day, starting at hour 0', () => {
    expect(result.trace.map((row) => row.hour)).toEqual(Array.from({ length: 24 }, (_, h) => h));
  });

  it('counts every species alive on each sample day', () => {
    expect(Object.fromEntries(result.alive)).toEqual({ betta: [1, 1], anubias: [2, 2], java_fern: [2, 2] });
  });

  it('writes JSON that parses, keyed by label then reading, each species’ count after them', () => {
    const parsed = JSON.parse(toJson([{ label: 'nano', result }])) as Record<string, Record<string, unknown>>;
    const species = ['betta', 'anubias', 'java_fern'].map((name) => `alive.${name}`);
    expect(new Set(Object.keys(parsed.nano!))).toEqual(new Set([...READINGS.map((r) => r.id), ...species]));
    expect(Object.values(parsed.nano!['alive.anubias'] as object)).toEqual([2, 2]);
  });
});

describe('keepTank', () => {
  const nano = findSetup('nano');
  const tuned = (optics: Partial<TunableConfig['optics']>): TunableConfig => ({
    ...DEFAULT_CONFIG,
    optics: { ...DEFAULT_CONFIG.optics, ...optics },
  });

  it('opens on the day of light its tuned optics give, not the shipped ones', () => {
    const config = tuned({ waterAttenuationPerCm: 2 * DEFAULT_CONFIG.optics.waterAttenuationPerCm });
    let opened: SimulationState | undefined;
    keepTank(nano, { config, untilTick: 0, observe: (state) => (opened ??= state) });

    expect(opened!.resources.lightByHour).toEqual(scheduledLightHistory(opened!, config.optics));
    expect(opened!.resources.lightByHour).not.toEqual(scheduledLightHistory(opened!, DEFAULT_CONFIG.optics));
  });

  it('reports a refused chore but not a routine no-op', () => {
    const nano = findSetup('nano');
    const setup: Setup = {
      ...nano,
      schedule: [
        { every: 1, action: { type: 'dose', amountMl: 100 } },
        { every: 1, action: { type: 'scrubAlgae' } },
        { every: 1, action: { type: 'trimPlants', targetSize: 100 } },
      ],
    };
    const refused: string[] = [];
    keepTank(setup, { config: DEFAULT_CONFIG, untilTick: 24, onRefusal: (type) => refused.push(type) });
    expect(refused).toEqual(['dose']);
  });

  it('reports a refused rescue change', () => {
    const setup: Setup = { ...findSetup('nano'), schedule: [], rescue: { day: 1, share: 0, tapKh: 5 } };
    const refused: string[] = [];
    keepTank(setup, { config: DEFAULT_CONFIG, untilTick: 24, onRefusal: (type) => refused.push(type) });
    expect(refused).toEqual(['waterChange']);
  });
});

describe('the keeper’s rescape', () => {
  it('fires once, at the keeper hour of its day', () => {
    const setup: Setup = { ...findSetup('nano'), hardscape: ['driftwood'], rescapeOn: 2 };
    const reset: number[] = [];
    let tannins = Infinity;
    keepTank(setup, {
      config: DEFAULT_CONFIG,
      untilTick: 4 * 24,
      observe: (state) => {
        const [wood] = state.equipment.hardscape.items;
        if (wood.tannins > tannins) reset.push(state.tick);
        tannins = wood.tannins;
      },
    });
    expect(reset).toEqual([24 + KEEPER_HOUR + 1]);
  });
});

describe('a heater failing', () => {
  it('holds the water at its target until its day, and lets it cool to the room from there', () => {
    const setup: Setup = { ...findSetup('nano'), roomF: 60, heaterFailsOn: 2 };
    const temperature = (untilTick: number): number =>
      keepTank(setup, { config: DEFAULT_CONFIG, untilTick }).resources.temperature;
    const target = toCelsius(setup.heaterF!);
    expect(temperature(24 + KEEPER_HOUR)).toBeCloseTo(target, 0);
    expect(temperature(6 * 24)).toBeLessThan(target - 5);
  });
});

describe('the keeper’s gravel vac', () => {
  it('pulls mulm out of the bed at each water change', () => {
    const nano = findSetup('nano');
    const reserve = (vacuum: number): number =>
      keepTank({ ...nano, vacuum }, { config: DEFAULT_CONFIG, untilTick: 8 * 24 }).equipment.substrate
        .organicReserve.grams;
    expect(reserve(0.5)).toBeLessThan(reserve(0));
  });
});
