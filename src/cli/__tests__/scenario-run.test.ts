import { describe, it, expect } from 'vitest';
import { applyAction, STOCKS, unmoved } from '../../simulation/index.js';
import { TABLE } from '../scenarios/readings.js';
import { toJson } from '../scenarios/report.js';
import { faultsTold, keepTank, refusalsOf, runScenario, sampleDays } from '../scenarios/run.js';
import { findSetup, keeperOf, openTank, type Setup } from '../scenarios/setups.js';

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

describe('keeperOf', () => {
  it('counts the days of the run on the clock of the tank it opens', () => {
    const nano = findSetup('nano');
    const routine = { every: 7, action: { type: 'scrubAlgae' } } as const;
    const { state } = openTank(nano);
    const { age } = nano.recipe;
    const schedule = [{ on: 2, action: { type: 'topOff' } } as const, routine, { ...routine, from: 3, until: 9 }];
    expect(keeperOf({ ...nano, keeper: { schedule, hour: 8 } }, state)).toEqual({
      schedule: [{ on: age + 2, action: { type: 'topOff' } }, { ...routine, from: age + 1 }, { ...routine, from: age + 3, until: age + 9 }],
      hour: 8,
    });
  });
});

describe('a setup', () => {
  it('goes on with its recipe’s routine, and starts a chore given to the run on day 1', () => {
    const low = findSetup('low-tech');
    const { state } = openTank(low);
    expect(keeperOf(low, state)).toEqual(low.recipe.keeper);

    const fed: Setup = { ...low, keeper: { schedule: [{ every: 7, action: { type: 'topOff' } }] } };
    expect(keeperOf(fed, state).schedule).toMatchObject([{ from: low.recipe.age + 1 }]);
  });
});

describe('openTank', () => {
  it('opens an uncycled tank new, with everything its life puts in it there at once', () => {
    const { state, refusals } = openTank({ ...findSetup('shrimp-fish'), uncycled: true });
    expect([state.tick, state.resources.mediaComammox]).toEqual([0, 0]);
    expect([state.fish.length, state.plants.length, state.colonies.length]).toEqual([6, 6, 1]);
    expect(refusals).toEqual([]);
  });
});

describe('keepTank', () => {
  it('lives a month of fish hunting a breeding colony the same way twice', () => {
    const month = (): ReturnType<typeof keepTank> => keepTank(findSetup('shrimp-fish'), () => ({ days: 30 }));
    const first = month();
    expect(first.ended.colonies).toHaveLength(1);
    expect(first.ended.colonies).not.toEqual(first.opened.colonies);
    expect(month()).toStrictEqual(first);
  });
});

describe('what befalls a tank as it is opened', () => {
  it('is told where it took a stock past its bound, on the first day of the run', () => {
    const { temperature } = STOCKS;
    const scalded: Setup = {
      ...findSetup('nano'),
      befalls: (tank) => applyAction({ ...tank, resources: { ...tank.resources, temperature: temperature.bounds.max }, environment: { ...tank.environment, tapWaterTemperature: 2 * temperature.bounds.max } }, { type: 'waterChange', amount: 0.5 }),
    };
    expect(faultsTold('nano', { opened: openTank(scalded).state, faults: openTank(scalded).faults })).toEqual([expect.stringMatching(/^nano, day 1: The water taken .* past its warmest by keeper \(waterChange\)$/)]);
  });
});

describe('runScenario', () => {
  const result = runScenario(findSetup('nano'), { days: 2, traceDay: 1 });

  it('samples each reading once per sample day', () => {
    expect(result.days).toEqual([1, 2]);
    for (const reading of TABLE) expect(result.cells[reading.id]).toHaveLength(2);
  });

  it('reads the days it is asked for and no other, a colony gone by then as none', () => {
    const shrimp = findSetup('shrimp-tank');
    const poisoned: Setup = { ...shrimp, befalls: (tank) => unmoved({ ...tank, colonies: tank.colonies.map((colony) => ({ ...colony, condition: 1e-9 })), resources: { ...tank.resources, oxygen: 0, gh: 0, ammonia: 1e6 } }) };
    const { days, cells } = runScenario(poisoned, { checkIns: [2, 3] });
    expect(days).toEqual([2, 3]);
    expect(cells.cherry_shrimp_mass).toEqual([{ value: 0, grade: 'R' }, { value: 0, grade: 'R' }]);
    expect(cells.cherry_shrimp_condition.map(({ value }) => value)).toEqual([null, null]);
  });

  it('counts the dead from the tank’s opening, whatever had died in it before', () => {
    const nano = findSetup('nano');
    const bereaved: Setup = { ...nano, befalls: (tank) => unmoved({ ...tank, deaths: { ...tank.deaths, plants: { count: 3, last: tank.tick } } }) };
    const { cells } = runScenario(bereaved, { checkIns: [2] });
    expect(cells.plants_died).toEqual([{ value: 0, grade: 'G' }]);
  });

  it('traces every hour of the traced day, starting at hour 0', () => {
    expect(result.trace.map((row) => row.hour)).toEqual(Array.from({ length: 24 }, (_, h) => h));
  });

  it('counts every species alive on each sample day', () => {
    expect(Object.fromEntries(result.alive)).toEqual({ betta: [1, 1], anubias: [2, 2], java_fern: [2, 2] });
  });

  it('watches the days after a chore set for one day', () => {
    const setup: Setup = { ...findSetup('nano'), keeper: { schedule: [{ on: 2, action: { type: 'mediaSwap' } }] } };
    expect(runScenario(setup, { days: 5 }).days).toEqual([1, 3, 4, 5]);
  });

  it('reports what the tank refused, in its making and in the run', () => {
    const nano = findSetup('nano');
    const refusing = { ...nano, recipe: { ...nano.recipe, age: 1, life: [{ on: 1, action: { type: 'dose', amountMl: 1000 } } as const] } };
    const keeper = { schedule: [{ on: 1, action: { type: 'cutPower', device: 'co2Generator', hours: 6 } } as const] };
    const refused = runScenario({ ...refusing, keeper }, { days: 2 });
    expect(refused.refusals.map(({ type }) => type)).toEqual(['dose', 'cutPower']);
    expect(refusalsOf('nano', refused)).toEqual([
      expect.stringMatching(/^nano, day 1 of its life: dose refused: /),
      expect.stringMatching(/^nano, day 1: cutPower refused: /),
    ]);
  });

  it('writes JSON that parses, keyed by label then reading, each species’ count after them', () => {
    const parsed = JSON.parse(toJson([{ label: 'nano', result }])) as Record<string, Record<string, unknown>>;
    const species = ['betta', 'anubias', 'java_fern'].map((name) => `alive.${name}`);
    expect(new Set(Object.keys(parsed.nano!))).toEqual(new Set([...TABLE.map((r) => r.id), ...species]));
    expect(Object.values(parsed.nano!['alive.anubias'] as object)).toEqual([2, 2]);
  });
});
