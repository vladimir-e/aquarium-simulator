import { describe, it, expect, vi } from 'vitest';
import { DEFAULT_CONFIG } from '../../simulation/config/index.js';
import { MAX_DOSE_ML, MAX_ROOT_TABS } from '../../simulation/index.js';
import { parseScenarioArgs } from '../scenarios/command.js';
import type { ScheduleEntry } from '../../keeper/index.js';
import { parseScheduleFlag } from '../scenarios/schedule-flags.js';
import { findSetup, type Setup } from '../scenarios/setups.js';
import { applyTweaks, parseTweak } from '../scenarios/tweaks.js';

const tweaked = (setup: Setup, ...args: string[]): Setup =>
  applyTweaks({ setup, config: DEFAULT_CONFIG }, parseScenarioArgs(args).tweaks).setup;

describe('schedule flags', () => {
  it('reads an amount with its unit and an optional period', () => {
    expect(parseScheduleFlag('feed', '2g/1d')).toEqual({
      type: 'feed',
      entry: { every: 1, action: { type: 'feed', amount: 2 } },
    });
    expect(parseScheduleFlag('water-change', '50%/3d')?.entry).toEqual({
      every: 3,
      action: { type: 'waterChange', amount: 0.5 },
    });
    expect(parseScheduleFlag('dose', '3ml/2w')?.entry).toEqual({ every: 14, action: { type: 'dose', amountMl: 3 } });
    expect(parseScheduleFlag('root-tab', '4tab/30d')?.entry).toEqual({ every: 30, action: { type: 'rootTab', count: 4 } });
  });

  it('falls back to the usual cadence, and feeds a share of stock mass on a percentage', () => {
    expect(parseScheduleFlag('feed', '3%')?.entry).toEqual({
      every: 1,
      action: { type: 'feed', shareOfStock: 0.03 },
    });
    expect(parseScheduleFlag('water-change', '25%')?.entry).toMatchObject({ every: 7 });
    expect(parseScheduleFlag('trim', undefined)?.entry).toMatchObject({ every: 7 });
  });

  it('takes only a period for an action without an amount', () => {
    expect(parseScheduleFlag('scrub', '3d')).toEqual({
      type: 'scrubAlgae',
      entry: { every: 3, action: { type: 'scrubAlgae' } },
    });
  });

  it('reads off as dropping the action', () => {
    expect(parseScheduleFlag('water-change', 'off')).toEqual({ type: 'waterChange', entry: null });
  });

  it('refuses a root tab schedule the engine would refuse at every push', () => {
    expect(parseScheduleFlag('root-tab', `${MAX_ROOT_TABS}tab`)?.entry?.action).toEqual({ type: 'rootTab', count: MAX_ROOT_TABS });
    expect(() => parseScheduleFlag('root-tab', '1.5tab')).toThrow(/whole tabs/);
    expect(() => parseScheduleFlag('root-tab', `${MAX_ROOT_TABS + 1}tab`)).toThrow(/whole tabs/);
  });

  it('refuses a dose schedule over the engine’s cap', () => {
    expect(parseScheduleFlag('dose', `${MAX_DOSE_ML}ml`)?.entry?.action).toEqual({ type: 'dose', amountMl: MAX_DOSE_ML });
    expect(() => parseScheduleFlag('dose', `${MAX_DOSE_ML + 1}ml`)).toThrow(/at most/);
  });

  it('refuses a missing or wrong unit, a zero amount or period, a third segment, and over 100 %', () => {
    expect(() => parseScheduleFlag('feed', '2')).toThrow(/g or %/);
    expect(() => parseScheduleFlag('dose', '3g')).toThrow(/ml/);
    expect(() => parseScheduleFlag('root-tab', '4ml')).toThrow(/tab/);
    expect(() => parseScheduleFlag('feed', '0g')).toThrow(/positive/);
    expect(() => parseScheduleFlag('feed', '2g/0d')).toThrow(/at least a day/);
    expect(() => parseScheduleFlag('feed', '2g/1d/junk')).toThrow(/<amount>\[\/<period>\]/);
    expect(() => parseScheduleFlag('trim', 'weekly')).toThrow(/<n>d/);
    expect(() => parseScheduleFlag('water-change', '150%')).toThrow(/100%/);
  });

  it('leaves unknown flags to the caller', () => {
    expect(parseScheduleFlag('vacuum', '1d')).toBeNull();
    expect(parseScheduleFlag('toString', '1d')).toBeNull();
  });
});

describe('schedule overrides', () => {
  const base = findSetup('low-tech');
  const ofType = (setup: Setup, type: string): ScheduleEntry[] =>
    setup.schedule.filter((e) => e.action.type === type);

  it('replaces an action in place', () => {
    const setup = tweaked(base, '--feed=2g');
    expect(ofType(setup, 'feed')).toEqual([{ every: 1, action: { type: 'feed', amount: 2 } }]);
    expect(setup.schedule.findIndex((e) => e.action.type === 'feed')).toBe(
      base.schedule.findIndex((e) => e.action.type === 'feed')
    );
    expect(setup.schedule).toHaveLength(base.schedule.length);
  });

  it('drops an action on off, and adds one the setup lacks', () => {
    const setup = tweaked(base, '--water-change=off', '--top-off=off');
    expect(ofType(setup, 'waterChange')).toEqual([]);
    expect(setup.schedule).toHaveLength(base.schedule.length - 2);
    expect(ofType(tweaked(findSetup('low-flow'), '--dose=2ml'), 'dose')).toHaveLength(1);
  });

  it('composes by repetition, in order', () => {
    expect(ofType(tweaked(base, '--feed=off', '--feed=1g'), 'feed')).toHaveLength(1);
    expect(ofType(tweaked(base, '--feed=1g', '--feed=off'), 'feed')).toHaveLength(0);
  });

  it('leaves the preset untouched', () => {
    const before = base.schedule.length;
    tweaked(base, '--feed=off');
    expect(base.schedule).toHaveLength(before);
  });
});

describe('scenario arguments', () => {
  it('separates setups, run flags and tweaks', () => {
    const args = parseScenarioArgs(['nano', '--days=300', '--trace=5', '--json=out.json', '--fish=guppy:3']);
    expect(args.setups.map((s) => s.name)).toEqual(['nano']);
    expect(args.days).toBe(300);
    expect(args.traceDay).toBe(5);
    expect(args.json).toBe('out.json');
    expect(args.tweaks.map((t) => t.text)).toEqual(['--fish=guppy:3']);
  });

  it('refuses an unknown setup, a duplicate setup, an empty --json= and bad days', () => {
    expect(() => parseScenarioArgs(['atlantis'])).toThrow(/Unknown setup/);
    expect(() => parseScenarioArgs(['nano', 'nano'])).toThrow(/twice/);
    expect(() => parseScenarioArgs(['--json='])).toThrow(/file name/);
    expect(() => parseScenarioArgs(['--days=0'])).toThrow(/whole days/);
  });

  it('refuses inherited object keys as species', () => {
    expect(() => parseTweak('fish', 'toString')).toThrow(/Unknown fish species/);
    expect(() => parseTweak('plant', '__proto__')).toThrow(/Unknown plant species/);
  });

  it('plants a group at the size it names, and refuses one that is not a positive number', () => {
    expect(tweaked(findSetup('nano'), '--plant=java_fern:1:100').plants.at(-1)).toEqual({
      species: 'java_fern',
      count: 1,
      size: 100,
    });
    expect(() => parseTweak('plant', 'java_fern:1:big')).toThrow(/positive number/);
  });

  it('stocks fish at the size it names, and refuses one no fish is stocked at', () => {
    const nano = findSetup('nano');
    expect(tweaked(nano, '--fish=guppy:2:40').fish.at(-1)).toEqual({ species: 'guppy', count: 2, sex: 'female', size: 40 });
    expect(tweaked(nano, '--fish=guppy:2').fish.at(-1)).toEqual({ species: 'guppy', count: 2, sex: 'female' });
    for (const size of ['120', '0.1', 'big', '']) {
      expect(() => parseTweak('fish', `guppy:1:${size}`)).toThrow(/stocked from/);
    }
  });
});

describe('the gravel vac', () => {
  const nano = findSetup('nano');

  it('sets the share vacuumed at every water change, or turns it off', () => {
    expect(tweaked(nano, '--vac=40%').vacuum).toBe(0.4);
    expect(tweaked(nano, '--vac=off').vacuum).toBe(0);
    expect(tweaked(nano, '--vac=40%', '--water-change=50%').vacuum).toBe(0.4);
  });

  it('refuses a share without a percent sign or over 100 %', () => {
    expect(() => parseTweak('vac', '0.4')).toThrow(/share/);
    expect(() => parseTweak('vac', '120%')).toThrow(/share/);
  });
});

describe('the room and its heater', () => {
  const nano = findSetup('nano');

  it('sets the room and the heater’s target, or takes the heater out', () => {
    expect(tweaked(nano, '--room=60', '--heater=90')).toMatchObject({ roomF: 60, heaterF: 90 });
    expect(tweaked(nano, '--room-co2=420')).toMatchObject({ roomCo2: 420 });
    expect(tweaked(nano, '--room-humidity=70')).toMatchObject({ roomHumidity: 70 });
    expect(tweaked(nano, '--heater=off').heaterF).toBeNull();
    expect(() => parseTweak('heater', undefined)).toThrow(/heater/);
  });
});

describe('the heater failing', () => {
  const nano = findSetup('nano');

  it('takes the day it fails on, the heater’s target kept', () => {
    expect(tweaked(nano, '--heater-off=30')).toMatchObject({ heaterFailsOn: 30, heaterF: nano.heaterF });
  });

  it('warns there is no heater to fail, whichever flag comes first', () => {
    const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    try {
      tweaked(nano, '--heater-off=30', '--heater=off');
      tweaked(nano, '--heater=off', '--heater-off=30');
      expect(stderr.mock.calls.map(([text]) => String(text))).toEqual(
        Array(2).fill('warning: --heater-off: nano has no heater to fail.\n')
      );
    } finally {
      stderr.mockRestore();
    }
  });

  it('refuses a bare flag or a day that is not a whole positive number', () => {
    expect(() => parseTweak('heater-off', undefined)).toThrow(/day/);
    expect(() => parseTweak('heater-off', '2.5')).toThrow(/heater-off day/);
  });
});

describe('the filter outage', () => {
  it('takes its day and its hours, and refuses either missing or broken', () => {
    expect(tweaked(findSetup('nano'), '--filter-off=30:12')).toMatchObject({ filterOff: { day: 30, hours: 12 } });
    for (const raw of [undefined, '30', '30:12:1']) expect(() => parseTweak('filter-off', raw)).toThrow(/<day>:<hours>/);
    expect(() => parseTweak('filter-off', '30:0')).toThrow(/filter-off hours/);
  });
});

describe('the blackout', () => {
  it('takes its day and how many it lasts, and refuses either missing or broken', () => {
    expect(tweaked(findSetup('nano'), '--blackout=30:5')).toMatchObject({ blackout: { day: 30, days: 5 } });
    for (const raw of [undefined, '30', '30:5:1']) expect(() => parseTweak('blackout', raw)).toThrow(/<day>:<days>/);
    expect(() => parseTweak('blackout', '30:0')).toThrow(/blackout days/);
  });
});

describe('the light', () => {
  it('is scaled, and run for other hours where they are given', () => {
    const nano = findSetup('nano');
    const { par, hours } = nano.light!;
    expect(tweaked(nano, '--light=2').light).toEqual({ par: 2 * par, hours });
    expect(tweaked(nano, '--light=2:12').light).toEqual({ par: 2 * par, hours: 12 });
    for (const raw of ['2:25', '2:0', '2:12:1']) expect(() => parseTweak('light', raw)).toThrow(/hours/);
  });
});

describe('the filter media', () => {
  it('are rinsed in tank or tap water, every period or once on a day', () => {
    expect(parseScheduleFlag('filter-clean', '4w:tank')?.entry).toEqual({ every: 28, action: { type: 'filterClean', water: 'tank' } });
    expect(parseScheduleFlag('filter-clean', '30:tap')?.entry).toEqual({ on: 30, action: { type: 'filterClean', water: 'tap' } });
    for (const raw of [undefined, '30', '30:bleach', '30:tap:1']) expect(() => parseScheduleFlag('filter-clean', raw)).toThrow(/tank\|tap/);
    expect(() => parseScheduleFlag('filter-clean', '0:tap')).toThrow(/whole day/);
  });

  it('are swapped on a day, whole or by a share', () => {
    expect(parseScheduleFlag('media-swap', '30')?.entry).toEqual({ on: 30, action: { type: 'mediaSwap', share: 1 } });
    expect(parseScheduleFlag('media-swap', '30:50%')?.entry).toEqual({ on: 30, action: { type: 'mediaSwap', share: 0.5 } });
    for (const raw of ['30:0%', '30:150%', '30:0.5']) expect(() => parseScheduleFlag('media-swap', raw)).toThrow(/<share>/);
    expect(() => parseScheduleFlag('media-swap', undefined)).toThrow(/whole day/);
  });
});

describe('a fishless cycle', () => {
  it('takes the fish out and doses ammonia on a day', () => {
    const setup = tweaked(findSetup('low-flow'), '--fish=off', '--ammonia=1:2ppm');
    expect(setup.fish).toEqual([]);
    expect(setup.schedule).toContainEqual({ on: 1, action: { type: 'doseAmmonia', ppm: 2 } });
    for (const raw of [undefined, '1', '1:2', '1:0ppm']) expect(() => parseTweak('ammonia', raw)).toThrow(/<n>ppm/);
  });
});

describe('a setup without its colonies', () => {
  it('takes them out, and adds after it only what is asked', () => {
    const boom = findSetup('snail-boom');
    expect(tweaked(boom, '--colony=off').colonies).toEqual([]);
    expect(tweaked(boom, '--colony=off', '--colony=nerite:3').colonies).toEqual([{ species: 'nerite', count: 3 }]);
  });
});

describe('the rescue change', () => {
  const nano = findSetup('nano');

  it('takes its day, its share and the hardness of its water', () => {
    expect(tweaked(nano, '--rescue=300:50%:5').rescue).toEqual({ day: 300, share: 0.5, tapKh: 5 });
  });

  it('refuses a missing or malformed part', () => {
    expect(() => parseTweak('rescue', undefined)).toThrow(/rescue/);
    for (const raw of ['300', '300:50%', '300:50:5', '2.5:50%:5', '300:0%:5', '300:0.0%:5', '300:50%:5:1']) {
      expect(() => parseTweak('rescue', raw), raw).toThrow(/rescue/);
    }
  });
});

describe('the rescape', () => {
  const nano = findSetup('nano');

  it('takes the day to rescape on', () => {
    expect(tweaked(nano, '--rescape=30').rescapeOn).toBe(30);
  });

  it('refuses a bare flag or a day that is not a whole positive number', () => {
    expect(() => parseTweak('rescape', undefined)).toThrow(/day/);
    expect(() => parseTweak('rescape', '0')).toThrow(/rescape day/);
    expect(() => parseTweak('rescape', '2.5')).toThrow(/rescape day/);
  });
});
