import { describe, it, expect } from 'vitest';
import {
  applyAction,
  createSimulation,
  tick,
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

describe('a device switched off', () => {
  const lit = tank({ light: { enabled: true, par: 40, schedule: { startHour: 10, duration: 8 } } });

  it('comes back on when its hours are up, whatever hour that is', () => {
    const hours = hourly(lit, [{ on: 2, action: { type: 'switchOff', device: 'light', hours: 30 } }], 4);
    const dark = [...hours.values()].filter(({ equipment }) => !equipment.light.enabled).map((state) => state.tick);
    expect(dark).toEqual(Array.from({ length: 30 }, (_, hour) => eveningOf(2) + 1 + hour));
  });

  it('stays off without them', () => {
    const { state } = run(lit, [{ on: 1, action: { type: 'switchOff', device: 'light' } }], { days: 4 });
    expect(state.equipment.light.enabled).toBe(false);
  });

  const off = (on: number, hours?: number): Schedule[number] => ({ on, action: { type: 'switchOff', device: 'light', hours } });
  const darkHours = (schedule: Schedule, days: number): number =>
    [...hourly(lit, schedule, days).values()].filter(({ equipment }) => !equipment.light.enabled).length;

  it('stays off until the last of its outages is over, whichever is listed first', () => {
    for (const schedule of [[off(1, 48), off(2, 6)], [off(2, 6), off(1, 48)]]) expect(darkHours(schedule, 6)).toBe(48);
    expect(darkHours([off(1, 30), off(2, 30)], 6)).toBe(24 + 30);
    expect(run(lit, [off(1, 30), off(2, 30)], { days: 6 }).history.refusals).toEqual([]);
  });

  it('stays off for good once it has failed, whatever outage comes after', () => {
    expect(run(lit, [off(1), off(2, 6)], { days: 5 }).state.equipment.light.enabled).toBe(false);
  });

  it('is refused where the tank does not run it, and never comes on', () => {
    const unlit = tank({ light: { enabled: false } });
    const { state, history: { refusals } } = run(unlit, [off(1, 6), off(3)], { days: 5 });
    expect(state.equipment.light.enabled).toBe(false);
    expect(refusals.map(({ tick: at }) => at)).toEqual([eveningOf(1), eveningOf(3)]);
  });

  it('is refused, and stays on, for hours that are not whole and 1 or more', () => {
    const { state, history: { refusals } } = run(lit, [off(1, 0), off(2, 2.5)], { days: 4 });
    expect(state.equipment.light.enabled).toBe(true);
    expect(refusals).toHaveLength(2);
  });

  it('comes back in a run that brought the device in', () => {
    const kept: Schedule = [{ on: 1, action: { type: 'setDevice', device: 'filter', settings: { enabled: true } } }, { on: 2, action: { type: 'switchOff', device: 'filter', hours: 3 } }];
    const unfiltered = tank({ filter: { enabled: false } });
    const hours = hourly(unfiltered, kept, 4);
    const running = [...hours.values()].filter(({ equipment }) => equipment.filter.enabled).map((state) => state.tick);
    const out = [1, 2, 3].map((hour) => eveningOf(2) + hour);
    expect(running).toEqual(Array.from({ length: 4 * 24 - eveningOf(1) }, (_, hour) => eveningOf(1) + 1 + hour).filter((tick) => !out.includes(tick)));
    expect(run(unfiltered, kept, { days: 4 }).history.refusals).toEqual([]);
  });

  const turned = (on: number, enabled: boolean): Schedule[number] => ({ on, action: { type: 'setDevice', device: 'light', settings: { enabled } } });

  it('comes back from its own outage, whatever failure was mended before it', () => {
    expect(darkHours([off(1), turned(3, true), off(5, 6)], 8)).toBe(2 * 24 + 6);
  });

  it('stays off where it was set so, by the schedule or by hand, and its outage is refused', () => {
    const { state, history: { refusals } } = run(lit, [turned(1, false), off(2, 6)], { days: 4 });
    expect(state.equipment.light.enabled).toBe(false);
    expect(refusals.map(({ tick: at, type }) => [at, type])).toEqual([[eveningOf(2), 'switchOff']]);

    const schedule = [off(1, 48)];
    const byHand = [true, false].reduce(
      (at, enabled) => applyAction(tick(at), { type: 'setDevice', device: 'light', settings: { enabled } }).state,
      run(lit, schedule, { untilTick: eveningOf(1) + 3 }).state
    );
    expect(run(byHand, schedule, { days: 4 }).state.equipment.light.enabled).toBe(false);
  });

  it('is the same life however the run is split', () => {
    const schedules: Schedule[] = [
      [turned(1, false), turned(2, true), off(3, 6)],
      [turned(1, false), off(2, 30)],
      [off(1), turned(2, true), off(3, 6)],
      [off(1, 30), off(2, 30)],
    ];
    for (const schedule of schedules) {
      const whole = run(lit, schedule, { days: 4 });
      for (const join of [eveningOf(1) + 3, 24, eveningOf(2) + 1, 48, eveningOf(3) + 3, eveningOf(3) + 6]) {
        const first = run(lit, schedule, { untilTick: join });
        const second = run(first.state, schedule, { untilTick: 4 * 24 });
        expect(second.state).toStrictEqual(whole.state);
        expect(joinHistory(first.history, second.history)).toStrictEqual(whole.history);
      }
    }
  });

  it('comes back at the join of two runs where its hours end there', () => {
    const schedule = [off(1, 6)];
    const first = run(lit, schedule, { untilTick: eveningOf(1) + 6 });
    expect(first.state.equipment.light.enabled).toBe(false);
    expect(run(first.state, schedule, { days: 2 }).state).toStrictEqual(run(lit, schedule, { untilTick: eveningOf(3) + 6 }).state);
  });
});

describe('runForward', () => {
  const schedule: Schedule = [
    { every: 1, action: { type: 'feed', shareOfStock: 0.01 } },
    { every: 2, action: { type: 'waterChange', amount: 0.25 } },
    { on: 3, action: { type: 'switchOff', device: 'filter', hours: 12 } },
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

    expect(first.state.equipment.filter.enabled).toBe(false);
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
        { on: 1, action: { type: 'switchOff', device: 'co2Generator' } },
      ],
      { days: 4 }
    );
    expect(refusals.map(({ tick: at, type }) => [at, type])).toEqual([
      [eveningOf(1), 'dose'],
      [eveningOf(1), 'waterChange'],
      [eveningOf(1), 'switchOff'],
      [eveningOf(3), 'dose'],
    ]);
    expect(refusals.every(({ message }) => message.length > 0)).toBe(true);
  });
});
