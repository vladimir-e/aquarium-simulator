import { describe, it, expect } from 'vitest';
import { DEFAULT_CONFIG } from '../../simulation/config/index.js';
import { scheduledLightHistory } from '../../simulation/equipment/index.js';
import { VACUUM_SHARE } from '../../keeper/index.js';
import { READINGS } from '../scenarios/readings.js';
import { toJson } from '../scenarios/report.js';
import { runScenario, sampleDays } from '../scenarios/run.js';
import { findSetup, openTank, toKeeper, type Setup } from '../scenarios/setups.js';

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

describe('toKeeper', () => {
  const nano = findSetup('nano');

  it('puts the setup’s one-off events ahead of its chores', () => {
    const { schedule } = toKeeper({
      ...nano,
      schedule: [{ every: 1, action: { type: 'topOff' } }],
      rescapeOn: 2,
      heaterFailsOn: 3,
      filterOff: { day: 4, hours: 5 },
      blackout: { day: 6, days: 2 },
      rescue: { day: 7, share: 0.5, tapKh: 8 },
    });
    expect(schedule).toEqual([
      { on: 2, action: { type: 'rescape' } },
      { on: 3, action: { type: 'switchOff', device: 'heater' } },
      { on: 4, action: { type: 'switchOff', device: 'filter', hours: 5 } },
      { on: 6, action: { type: 'switchOff', device: 'light', hours: 48 } },
      { on: 7, action: { type: 'waterChange', amount: 0.5, tapKh: 8 } },
      { every: 1, action: { type: 'topOff' } },
    ]);
  });

  it('leaves out an outage of a device the setup lacks', () => {
    const bare: Setup = {
      ...nano,
      schedule: [],
      heaterF: null,
      filter: null,
      light: null,
      heaterFailsOn: 1,
      filterOff: { day: 1, hours: 2 },
      blackout: { day: 1, days: 1 },
    };
    expect(toKeeper(bare).schedule).toEqual([]);
  });

  it('vacuums the setup’s share of the bed at every water change', () => {
    const schedule: Setup['schedule'] = [{ every: 7, action: { type: 'waterChange', amount: 0.25 } }];
    const vacuumed = (setup: Setup): unknown => toKeeper(setup).schedule[0]!.action;
    expect(vacuumed({ ...nano, schedule, vacuum: 0.4 })).toMatchObject({ vacuum: 0.4 });
    expect(vacuumed({ ...nano, schedule })).toMatchObject({ vacuum: VACUUM_SHARE });
  });
});

describe('openTank', () => {
  it('opens on the day of light its tuned optics give, not the shipped ones', () => {
    const { optics } = DEFAULT_CONFIG;
    const config = { ...DEFAULT_CONFIG, optics: { ...optics, waterAttenuationPerCm: 2 * optics.waterAttenuationPerCm } };
    const opened = openTank(findSetup('nano'), config);

    expect(opened.resources.lightByHour).toEqual(scheduledLightHistory(opened, config.optics));
    expect(opened.resources.lightByHour).not.toEqual(scheduledLightHistory(opened, optics));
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

  it('watches the days after a chore set for one day', () => {
    const setup: Setup = { ...findSetup('nano'), schedule: [{ on: 2, action: { type: 'mediaSwap' } }] };
    expect(runScenario(setup, { days: 5, config: DEFAULT_CONFIG }).days).toEqual([1, 3, 4, 5]);
  });

  it('writes JSON that parses, keyed by label then reading, each species’ count after them', () => {
    const parsed = JSON.parse(toJson([{ label: 'nano', result }])) as Record<string, Record<string, unknown>>;
    const species = ['betta', 'anubias', 'java_fern'].map((name) => `alive.${name}`);
    expect(new Set(Object.keys(parsed.nano!))).toEqual(new Set([...READINGS.map((r) => r.id), ...species]));
    expect(Object.values(parsed.nano!['alive.anubias'] as object)).toEqual([2, 2]);
  });
});
