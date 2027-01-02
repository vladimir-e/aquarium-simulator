import { describe, it, expect, vi } from 'vitest';
import { MAX_DOSE_ML, MAX_ROOT_TABS } from '../../simulation/index.js';
import { parseScenarioArgs, scenariosCommand } from '../scenarios/command.js';
import type { Chore, Schedule, ScheduleEntry } from '../../keeper/index.js';
import { emptyTank } from '../../presets/index.js';
import { stampOf } from '../presets/cache.js';
import { flagOf, isWatched, parseScheduleFlag, withEvent } from '../scenarios/schedule-flags.js';
import { findSetup, type Setup } from '../scenarios/setups.js';
import { applyTweaks, parseTweak } from '../scenarios/tweaks.js';

const tweaked = (setup: Setup, ...args: string[]): Setup =>
  applyTweaks(setup, parseScenarioArgs(args).tweaks);

const scheduleOf = (setup: Setup): Schedule => setup.keeper.schedule;

/** What a setup's life puts in the tank with an action of this type. */
const put = ({ recipe }: Setup, type: Chore['type']): Chore[] =>
  recipe.life.flatMap(({ action }) => (action.type === type ? [action] : []));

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

  it('falls back to the usual cadence, and feeds a share of stock mass on a percentage or so many pinches', () => {
    expect(parseScheduleFlag('feed', '3%')?.entry).toEqual({
      every: 1,
      action: { type: 'feed', shareOfStock: 0.03 },
    });
    expect(parseScheduleFlag('feed', '3x')?.entry).toEqual({ every: 1, action: { type: 'feed', pinches: 3 } });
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
    expect(() => parseScheduleFlag('feed', '2')).toThrow(/g or x or %/);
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
    scheduleOf(setup).filter((e) => e.action.type === type);

  it('replaces an action in place', () => {
    const setup = tweaked(base, '--feed=2g');
    expect(ofType(setup, 'feed')).toEqual([{ every: 1, action: { type: 'feed', amount: 2 } }]);
    expect(scheduleOf(setup).findIndex((e) => e.action.type === 'feed')).toBe(
      scheduleOf(base).findIndex((e) => e.action.type === 'feed')
    );
    expect(scheduleOf(setup)).toHaveLength(scheduleOf(base).length);
  });

  it('drops an action on off, and adds one the setup lacks', () => {
    const setup = tweaked(base, '--water-change=off', '--top-off=off');
    expect(ofType(setup, 'waterChange')).toEqual([]);
    expect(scheduleOf(setup)).toHaveLength(scheduleOf(base).length - 2);
    expect(ofType(tweaked(findSetup('low-flow'), '--dose=2ml'), 'dose')).toHaveLength(1);
  });

  it('takes the thinning along with the trim it follows', () => {
    const thinning = { action: { type: 'thinPlanting' } };
    expect(ofType(tweaked(base, '--trim=2w'), 'thinPlanting')).toMatchObject([{ every: 14, ...thinning }]);
    expect(ofType(tweaked(base, '--trim=off'), 'thinPlanting')).toEqual([]);
    expect(ofType(tweaked(findSetup('low-flow'), '--trim'), 'thinPlanting')).toMatchObject([thinning]);
  });

  it('composes by repetition, in order', () => {
    expect(ofType(tweaked(base, '--feed=off', '--feed=1g'), 'feed')).toHaveLength(1);
    expect(ofType(tweaked(base, '--feed=1g', '--feed=off'), 'feed')).toHaveLength(0);
  });

  it('leaves the preset untouched', () => {
    const before = scheduleOf(base).length;
    tweaked(base, '--feed=off');
    expect(scheduleOf(base)).toHaveLength(before);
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

  it.each([
    ['co2', '8'],
    ['co2', '0.2'],
    ['co2', undefined],
    ['room-co2', '-1'],
    ['room-humidity', '170'],
    ['tap-kh', '-1'],
    ['tap-gh', 'soft'],
    ['room', '130'],
    ['room', '34'],
    ['room', undefined],
    ['heater', '130'],
    ['heater', '20'],
    ['heater', undefined],
  ])('refuses --%s=%s, which its dial does not take, in the flag’s name', (flag, value) => {
    expect(() => parseTweak(flag, value)).toThrow(new RegExp(`^--${flag} must be .*, got "${value ?? ''}"`));
  });

  it('tells the range of a temperature in °F, and takes both its ends', () => {
    for (const [flag, ...ends] of [['room', '34.25', '119.75'], ['heater', '32', '122']] as const) {
      expect(() => parseTweak(flag, '1000')).toThrow(`--${flag} must be ${ends.join(' to ')} °F`);
      for (const end of ends) expect(() => emptyTank(tweaked(findSetup('nano'), `--${flag}=${end}`).recipe)).not.toThrow();
    }
  });

  it('refuses a light past what a fixture can put out, in the flag’s name', () => {
    expect(() => tweaked(findSetup('nano'), '--light=1000')).toThrow(/^--light must leave nano at 0 to \d+ PAR/);
  });

  it('refuses inherited object keys as species', () => {
    expect(() => parseTweak('fish', 'toString')).toThrow(/Unknown fish species/);
    expect(() => parseTweak('plant', '__proto__')).toThrow(/Unknown plant species/);
  });

  it('plants a group at the size it names, and refuses one no plant goes in at', () => {
    expect(put(tweaked(findSetup('nano'), '--plant=java_fern:1:100'), 'addPlant')).toContainEqual({
      type: 'addPlant',
      species: 'java_fern',
      initialSize: 100,
    });
    for (const size of ['big', '', '0.5', '120']) expect(() => parseTweak('plant', `java_fern:1:${size}`)).toThrow(/^--plant size must be 1 to 100 %/);
  });

  it('stocks fish at the size it names beside the last of its own, and refuses one no fish is stocked at', () => {
    const nano = findSetup('nano');
    const guppies = (...args: string[]): Schedule =>
      tweaked(nano, ...args).recipe.life.filter(({ action }) => action.type === 'addFish' && action.species === 'guppy');
    const betta = nano.recipe.life.find(({ action }) => action.type === 'addFish') as { on: number };
    const on = betta.on;
    expect(guppies('--fish=guppy:2:40')).toEqual(
      Array(2).fill({ on, action: { type: 'addFish', species: 'guppy', sex: 'female', size: 40 } })
    );
    expect(guppies('--fish=guppy')).toEqual([{ on, action: { type: 'addFish', species: 'guppy', sex: 'female' } }]);
    for (const size of ['120', '0.1', 'big', '']) {
      expect(() => parseTweak('fish', `guppy:1:${size}`)).toThrow(/stocked from/);
    }
  });
});

describe('what a tweak costs a grown tank', () => {
  const nano = findSetup('nano');
  const regrown = (...args: string[]): boolean => stampOf(tweaked(nano, ...args).recipe) !== stampOf(nano.recipe);

  it('grows it again where the tweak is to how it came to be', () => {
    for (const flag of ['--gal=20', '--tap-kh=8', '--light=1.5', '--fish=guppy:2', '--plant=anubias', '--rock=calcite_rock', '--colony=nerite:2', '--heater=off', '--co2=1']) {
      expect(regrown(flag), flag).toBe(true);
    }
  });

  it('opens it as it was grown where the tweak is to the keeper', () => {
    for (const flag of ['--feed=2g', '--water-change=off', '--vac=off', '--filter-off=30:12', '--rescape=30', '--ammonia=1:2ppm']) {
      expect(regrown(flag), flag).toBe(false);
    }
  });

  it('resizes the heater with the tank', () => {
    const watts = (setup: Setup): number => {
      const { equipment, tank } = emptyTank(setup.recipe);
      return equipment.heater.wattage / tank.capacity;
    };
    expect(watts(tweaked(nano, '--gal=40'))).toBeCloseTo(watts(nano), 10);
  });
});

describe('the gravel vac', () => {
  const nano = findSetup('nano');
  const vacuumed = (...args: string[]): unknown[] =>
    scheduleOf(tweaked(nano, ...args)).flatMap(({ action }) => (action.type === 'waterChange' ? [action.vacuum] : []));

  it('sets the share vacuumed at every water change, or turns it off, whichever flag comes first', () => {
    expect(vacuumed('--vac=40%')).toEqual([0.4]);
    expect(vacuumed('--vac=off')).toEqual([0]);
    expect(vacuumed('--vac=40%', '--water-change=50%')).toEqual([0.4]);
    expect(vacuumed('--water-change=50%', '--vac=40%')).toEqual([0.4]);
    expect(vacuumed('--water-change=50%')).toEqual(vacuumed());
  });

  it('refuses a share without a percent sign or over 100 %', () => {
    expect(() => parseTweak('vac', '0.4')).toThrow(/share/);
    expect(() => parseTweak('vac', '120%')).toThrow(/share/);
  });
});

describe('the room and its heater', () => {
  const nano = findSetup('nano');
  const kit = (...args: string[]): Setup['recipe']['tank'] => tweaked(nano, ...args).recipe.tank;

  it('sets the room and the heater’s target, or takes the heater out', () => {
    expect(kit('--room=68', '--heater=86')).toMatchObject({ roomTemperature: 20, heater: { enabled: true, targetTemperature: 30 } });
    expect(kit('--room-co2=420')).toMatchObject({ roomCo2: 420 });
    expect(kit('--room-humidity=70')).toMatchObject({ roomHumidity: 70 });
    expect(kit('--heater=off')).toMatchObject({ heater: { enabled: false } });
    expect(() => parseTweak('heater', undefined)).toThrow(/heater/);
  });
});

describe('what befalls a tank once', () => {
  const nano = findSetup('nano');
  const chores = scheduleOf(nano);

  it('goes ahead of the day’s chores, each on its day', () => {
    const events = ['--rescape=2', '--heater-off=3', '--filter-off=4:5', '--blackout=6:2', '--rescue=7:50%:8'];
    expect(scheduleOf(tweaked(nano, ...events))).toEqual([
      { on: 2, action: { type: 'rescape' } },
      { on: 3, action: { type: 'setDevice', device: 'heater', settings: { enabled: false } } },
      { on: 4, action: { type: 'cutPower', device: 'filter', hours: 5 } },
      { on: 6, action: { type: 'cutPower', device: 'light', hours: 48 } },
      { on: 7, action: { type: 'waterChange', amount: 0.5, tapKh: 8 } },
      ...chores,
    ]);
  });

  it('is replaced by the same flag given again, and by no other', () => {
    expect(scheduleOf(tweaked(nano, '--filter-off=4:5', '--heater-off=3', '--filter-off=9:1'))).toEqual([
      { on: 3, action: { type: 'setDevice', device: 'heater', settings: { enabled: false } } },
      { on: 9, action: { type: 'cutPower', device: 'filter', hours: 1 } },
      ...chores,
    ]);
  });

  it('is not a device set another way', () => {
    const set = (settings: { enabled?: boolean; targetTemperature?: number }): ScheduleEntry => ({ on: 3, action: { type: 'setDevice', device: 'heater', settings } });
    expect([set({ enabled: false }), set({ targetTemperature: 28 }), set({ enabled: true })].map((entry) => [flagOf(entry), isWatched(entry)])).toEqual([
      ['heater-off', false],
      ['setDevice', true],
      ['setDevice', true],
    ]);
    expect(withEvent([set({ targetTemperature: 28 })], set({ enabled: false }))).toEqual([set({ enabled: false }), set({ targetTemperature: 28 })]);
  });

  it('outlives a change to the routine water changes', () => {
    const [rescue, ...routine] = scheduleOf(tweaked(nano, '--rescue=7:50%:8', '--water-change=off', '--vac=40%'));
    expect(rescue).toEqual({ on: 7, action: { type: 'waterChange', amount: 0.5, tapKh: 8 } });
    expect(routine.some(({ action }) => action.type === 'waterChange')).toBe(false);
  });

  it('is refused with a part missing or broken', () => {
    for (const raw of [undefined, '2.5', '0']) {
      expect(() => parseTweak('rescape', raw)).toThrow(/day/);
      expect(() => parseTweak('heater-off', raw)).toThrow(/day/);
    }
    for (const raw of [undefined, '30', '30:12:1']) expect(() => parseTweak('filter-off', raw)).toThrow(/<day>:<hours>/);
    expect(() => parseTweak('filter-off', '30:0')).toThrow(/filter-off hours/);
    for (const raw of [undefined, '30', '30:5:1']) expect(() => parseTweak('blackout', raw)).toThrow(/<day>:<days>/);
    expect(() => parseTweak('blackout', '30:0')).toThrow(/blackout days/);
    for (const raw of [undefined, '300', '300:50%', '300:50:5', '2.5:50%:5', '300:0%:5', '300:0.0%:5', '300:50%:5:1']) {
      expect(() => parseTweak('rescue', raw), raw).toThrow(/rescue/);
    }
  });
});

describe('the light', () => {
  it('is scaled, and run for other hours where they are given, the CO₂ with it', () => {
    const highTech = findSetup('high-tech');
    const { light } = emptyTank(highTech.recipe).equipment;
    const kit = (flag: string): Setup['recipe']['tank'] => tweaked(highTech, flag).recipe.tank;
    expect(kit('--light=2').light).toEqual({ ...light, par: 2 * light.par });
    expect(kit('--light=2:12')).toMatchObject({
      light: { par: 2 * light.par, schedule: { duration: 12 } },
      co2Generator: { schedule: { duration: 12 } },
    });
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
    expect(put(setup, 'addFish')).toEqual([]);
    expect(scheduleOf(setup)).toContainEqual({ on: 1, action: { type: 'doseAmmonia', ppm: 2 } });
    for (const raw of [undefined, '1', '1:2', '1:0ppm']) expect(() => parseTweak('ammonia', raw)).toThrow(/<n>ppm/);
  });
});

describe('a setup without its colonies', () => {
  it('takes them out, and adds after it only what is asked', () => {
    const boom = findSetup('snail-boom');
    expect(put(tweaked(boom, '--colony=off'), 'addColony')).toEqual([]);
    expect(put(tweaked(boom, '--colony=off', '--colony=nerite:3'), 'addColony')).toEqual([
      { type: 'addColony', species: 'nerite', count: 3 },
    ]);
  });
});

describe('--bands', () => {
  it('prints the table’s bands and a setup’s own over them, each with its days', () => {
    const write = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    scenariosCommand(['guppy-pair', '--bands']);
    const text = write.mock.calls.map(([chunk]) => String(chunk)).join('');
    write.mockRestore();

    const [table, own] = text.split('guppy-pair overrides\n') as [string, string];
    expect(table).toMatch(/^fish .*\(of the start\)/m);
    expect(own).toMatch(/^fish .*\(of the start\) to day 30/m);
    expect(own.match(/^fish /gm)).toHaveLength(2);
  });
});
