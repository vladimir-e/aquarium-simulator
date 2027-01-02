import { describe, it, expect } from 'vitest';
import {
  applyAction,
  createSimulation,
  tick,
  tankConditions,
  totalFishMass,
  type SimulationConfig,
  type SimulationState,
} from '../simulation/index.js';
import { KEEPER_HOUR, SAMPLE_HOUR, dayOf, joinHistory, runForward, type Run, type RunLength, type Schedule } from './index.js';

const tank = (kit: Partial<SimulationConfig> = {}): SimulationState =>
  createSimulation({ tankCapacity: 60, ...kit }, 1);

const stocked = Array.from({ length: 6 }).reduce<SimulationState>(
  (state) => applyAction(state, { type: 'addFish', species: 'neon_tetra' }).state,
  tank()
);

const run = (state: SimulationState, schedule: Schedule, length: RunLength): Run =>
  runForward(state, { keeper: { schedule }, ...length });

/** The state every tick of a run leaves, by its tick. */
function hourly(state: SimulationState, schedule: Schedule, days: number): Map<number, SimulationState> {
  const hours = new Map<number, SimulationState>();
  runForward(state, { keeper: { schedule }, days, observe: ({ after }) => hours.set(after.tick, after) });
  return hours;
}

/** The tick a keeper's chores of a day are done at. */
const eveningOf = (day: number): number => (day - 1) * 24 + KEEPER_HOUR;

it('hands over each hour with what its keeper moved, chore by chore', () => {
  const schedule: Schedule = [
    { every: 1, action: { type: 'feed', pinches: 1 } },
    { every: 2, action: { type: 'waterChange', amount: 0.3 } },
    { every: 2, action: { type: 'dose', amountMl: 1 } },
    { every: 1, action: { type: 'dose', amountMl: 1000 } },
    { every: 1, action: { type: 'sellFry' } },
  ];
  const visits: string[][] = [];
  runForward(stocked, {
    keeper: { schedule },
    days: 3,
    observe: ({ chores, transfers }) => {
      if (chores.length > 0) visits.push(chores.map(({ type }) => type));
      expect(chores.flatMap((chore) => chore.transfers)).toEqual(transfers.filter(({ cause }) => cause === 'keeper'));
    },
  });
  expect(visits).toEqual([['feed', 'waterChange', 'dose'], ['feed'], ['feed', 'waterChange', 'dose']]);
});

it('tells every fault of the run, by the hour it came in', () => {
  const sound = tank({ heater: { wattage: 5000 } });
  const broken = { ...sound, equipment: { ...sound.equipment, heater: { ...sound.equipment.heater, targetTemperature: 90 } } };
  const passed: number[] = [];
  const { faults } = runForward(broken, {
    keeper: { schedule: [] },
    days: 1,
    observe: ({ faults: each, after }) => passed.push(...each.map(() => after.tick)),
  });
  expect(faults.length).toBeGreaterThan(0);
  expect(faults.map(({ tick: at }) => at)).toEqual(passed);
  expect(faults[0]).toMatchObject({ resource: 'temperature', cause: 'heater' });
  expect(run(sound, [], { days: 1 }).faults).toEqual([]);
});

describe('a schedule', () => {
  const doses = (schedule: Schedule, days: number): number[] =>
    run(tank(), schedule, { days })
      .state.logs.filter(({ message }) => /dosed/i.test(String(message)))
      .map(({ tick: at }) => at);

  it('does a recurring chore on the first day and every so many after, at the keeper’s hour', () => {
    expect(doses([{ every: 3, action: { type: 'dose', amountMl: 1 } }], 9)).toEqual([1, 4, 7].map(eveningOf));
  });

  it('refuses a period no chore can keep', () => {
    for (const every of [0, -7, 1.5, NaN]) {
      expect(() => run(tank(), [{ every, action: { type: 'topOff' } }], { days: 1 })).toThrow(RangeError);
    }
  });

  it('does a one-off on its day and no other', () => {
    expect(doses([{ on: 2, action: { type: 'dose', amountMl: 1 } }], 5)).toEqual([eveningOf(2)]);
  });

  it('counts a recurring chore from the day it starts, and keeps it to the last it may fall on', () => {
    const action = { type: 'dose', amountMl: 1 } as const;
    expect(doses([{ every: 2, from: 4, until: 8, action }], 12)).toEqual([4, 6, 8].map(eveningOf));
    expect(doses([{ every: 5, from: 6, action }], 12)).toEqual([6, 11].map(eveningOf));
    expect(doses([{ every: 5, from: 2, until: 11, action }], 14)).toEqual([2, 7].map(eveningOf));
  });

  it('is done at the hour its keeper names, and refuses one no day has', () => {
    const at = (hour: number): Run =>
      runForward(tank(), { keeper: { schedule: [{ on: 2, action: { type: 'dose', amountMl: 1 } }], hour }, days: 3 });
    expect(at(7).state.logs.filter(({ message }) => /dosed/i.test(String(message))).map(({ tick: when }) => when)).toEqual([24 + 7]);
    for (const hour of [-1, 24, 7.5, NaN]) expect(() => at(hour)).toThrow(RangeError);
  });

  it('feeds the share of the stock the fish weigh that day, and nothing to an empty tank', () => {
    const share = 0.02;
    const schedule: Schedule = [{ every: 1, action: { type: 'feed', shareOfStock: share } }];
    const evening = run(stocked, [], { untilTick: eveningOf(1) }).state;
    const byHand = tick(
      applyAction(evening, { type: 'feed', amount: share * totalFishMass(evening.fish) }).state
    );

    expect(run(evening, schedule, { untilTick: evening.tick + 1 }).state).toStrictEqual(byHand);
    expect(run(tank(), schedule, { days: 2 })).toMatchObject({ history: { refusals: [], chores: [] }, state: { resources: { food: { grams: 0 } } } });
  });
});

describe('a device out', () => {
  const lit = tank({ light: { enabled: true, par: 40, schedule: { startHour: 0, duration: 24 } } });
  const out = (on: number, hours: number): Schedule[number] => ({ on, action: { type: 'cutPower', device: 'light', hours } });
  const turned = (on: number, enabled: boolean): Schedule[number] => ({ on, action: { type: 'setDevice', device: 'light', settings: { enabled } } });
  const darkAt = (schedule: Schedule, days: number, start = lit): number[] =>
    [...hourly(start, schedule, days).values()].filter(({ tick: at, lightByHour }) => lightByHour[at % 24] === 0).map((state) => state.tick);
  const hoursFrom = (start: number, hours: number): number[] => Array.from({ length: hours }, (_, hour) => start + 1 + hour);

  it('runs again once its hours are up, whatever hour that is', () => {
    expect(darkAt([out(2, 30)], 4)).toEqual(hoursFrom(eveningOf(2), 30));
  });

  it('stays out until the last of its outages is over, whichever is listed first', () => {
    for (const schedule of [[out(1, 48), out(2, 6)], [out(2, 6), out(1, 48)]]) expect(darkAt(schedule, 6)).toEqual(hoursFrom(eveningOf(1), 48));
    expect(darkAt([out(1, 30), out(2, 30)], 6)).toEqual(hoursFrom(eveningOf(1), 24 + 30));
    expect(darkAt([out(1, 24), out(2, 24)], 6)).toEqual(hoursFrom(eveningOf(1), 48));
    expect(run(lit, [out(1, 48), out(2, 6), out(2, 30)], { days: 6 }).history.refusals).toEqual([]);
  });

  it('stays off where it is set so, before the outage or during it', () => {
    const failed = run(lit, [turned(1, false), out(2, 6)], { days: 4 });
    expect(tankConditions(failed.state).light.floor.par).toBe(0);
    expect(failed.history.refusals.map(({ tick: at, type }) => [at, type])).toEqual([[eveningOf(2), 'cutPower']]);

    const during = run(lit, [out(1, 30), turned(2, false)], { days: 5 }).state;
    expect([during.equipment.light, tankConditions(during).light.floor.par]).toEqual([{ ...lit.equipment.light, enabled: false }, 0]);
  });

  it('comes back in a run that brought the device in, or mended it', () => {
    const unlit = tank({ light: { ...lit.equipment.light, enabled: false } });
    expect(darkAt([turned(1, true), out(2, 3)], 4, unlit)).toEqual([...hoursFrom(0, eveningOf(1)), ...hoursFrom(eveningOf(2), 3)]);
    expect(darkAt([turned(1, false), turned(3, true), out(5, 6)], 8)).toEqual([...hoursFrom(eveningOf(1), 48), ...hoursFrom(eveningOf(5), 6)]);
  });

  it('is the same life however the run is split, and however little of its log is kept', () => {
    const schedules: Schedule[] = [
      [turned(1, false), turned(2, true), out(3, 6)],
      [turned(1, false), out(2, 30)],
      [out(1, 6), turned(2, true), out(3, 6)],
      [out(1, 30), out(2, 30)],
    ];
    for (const schedule of schedules) {
      const whole = run(lit, schedule, { days: 4 });
      for (const join of [eveningOf(1) + 3, 24, eveningOf(2) + 1, 48, eveningOf(3) + 3, eveningOf(3) + 6]) {
        const first = run(lit, schedule, { untilTick: join });
        const second = run(first.state, schedule, { untilTick: 4 * 24 });
        expect(second.state).toStrictEqual(whole.state);
        expect(joinHistory(first.history, second.history)).toStrictEqual(whole.history);
        const unlogged = run({ ...first.state, logs: [] }, schedule, { untilTick: 4 * 24 }).state;
        expect({ ...unlogged, logs: whole.state.logs }).toStrictEqual(whole.state);
      }
    }
  });
});

describe('runForward', () => {
  const schedule: Schedule = [
    { every: 1, action: { type: 'feed', shareOfStock: 0.01 } },
    { every: 2, action: { type: 'waterChange', amount: 0.25 } },
    { on: 3, action: { type: 'cutPower', device: 'filter', hours: 12 } },
  ];

  it('lives the same life twice from the same tank under the same keeper', () => {
    expect(run(stocked, schedule, { days: 5 })).toStrictEqual(run(stocked, schedule, { days: 5 }));
  });

  it('is the engine ticked by hand with the same actions', () => {
    let state = stocked;
    for (let hour = 0; hour < 4 * 24; hour++) {
      if (hour % 24 === KEEPER_HOUR) {
        state = applyAction(state, { type: 'feed', amount: 0.05 }).state;
        if (dayOf(hour) === 3) state = applyAction(state, { type: 'waterChange', amount: 0.3 }).state;
      }
      state = tick(state);
    }
    const kept = run(
      stocked,
      [
        { every: 1, action: { type: 'feed', amount: 0.05 } },
        { on: 3, action: { type: 'waterChange', amount: 0.3 } },
      ],
      { days: 4 }
    );
    expect(kept.state).toStrictEqual(state);
  });

  it('lives in two halves what it lives straight through, an outage across the join included', () => {
    const whole = run(stocked, schedule, { days: 5 });
    const first = run(stocked, schedule, { untilTick: eveningOf(3) + 4 });
    const second = run(first.state, schedule, { untilTick: 5 * 24 });

    expect(first.state.equipment.filter.outUntil).toBe(eveningOf(3) + 12);
    expect(second.state).toStrictEqual(whole.state);

    // The grams and litres a keeper tallies are running sums, so halving the
    // run re-associates them and the last place can differ; everything else is
    // the same history.
    const { tallies: joined, ...rest } = joinHistory(first.history, second.history);
    const { tallies: straight, ...through } = whole.history;
    expect(rest).toStrictEqual(through);
    expect(joined.foodFedG).toBeCloseTo(straight.foodFedG, 12);
    expect(joined.waterChangedL).toBeCloseTo(straight.waterChangedL, 12);
    expect({ ...joined, foodFedG: 0, waterChangedL: 0 }).toStrictEqual({ ...straight, foodFedG: 0, waterChangedL: 0 });
  });

  it('samples the tank once a day, and at any tick asked for but the first', () => {
    const { history } = runForward(stocked, { keeper: { schedule: [] }, days: 3, sampleAt: [0, 30, 38] });
    expect(history.ticks).toEqual([SAMPLE_HOUR, 30, 24 + SAMPLE_HOUR, 48 + SAMPLE_HOUR]);
  });

  it('samples as often as it is asked, the daily sample always among them, and refuses a rate no clock keeps', () => {
    const at = (sampleEvery?: number): number[] =>
      runForward(stocked, { keeper: { schedule: [] }, days: 2, sampleEvery }).history.ticks;
    expect(at(1)).toEqual(Array.from({ length: 48 }, (_, hour) => hour + 1));
    expect(at(6)).toEqual([2, 8, 14, 20, 26, 32, 38, 44]);
    expect(at()).toEqual([SAMPLE_HOUR, 24 + SAMPLE_HOUR]);
    for (const every of [0, -1, 1.5, NaN]) expect(() => at(every)).toThrow(RangeError);
  });

  it('reports what the engine refused and when, and not a routine chore with nothing to do', () => {
    const { history: { refusals } } = run(
      tank(),
      [
        { every: 2, action: { type: 'dose', amountMl: 1000 } },
        { every: 1, action: { type: 'scrubAlgae' } },
        { every: 1, action: { type: 'trimPlants', targetSize: 100 } },
        { every: 1, action: { type: 'rescape' } },
        { on: 1, action: { type: 'waterChange', amount: 0, tapKh: 5 } },
        { on: 1, action: { type: 'cutPower', device: 'co2Generator', hours: 6 } },
      ],
      { days: 4 }
    );
    expect(refusals.map(({ tick: at, type }) => [at, type])).toEqual([
      [eveningOf(1), 'dose'],
      [eveningOf(1), 'waterChange'],
      [eveningOf(1), 'cutPower'],
      [eveningOf(3), 'dose'],
    ]);
    expect(refusals.every(({ message }) => message.length > 0)).toBe(true);
  });
});
