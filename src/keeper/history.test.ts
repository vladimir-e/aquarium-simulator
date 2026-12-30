import { describe, it, expect } from 'vitest';
import {
  DEFAULT_CONFIG,
  applyAction,
  coverage,
  createLog,
  createSimulation,
  freeAmmoniaPpm,
  getMassFromPpm,
  liters,
  measured,
  type LogEntry,
  type SimulationState,
} from '../simulation/index.js';
import {
  KEEPER_HOUR,
  READINGS,
  READING_IDS,
  historyOf,
  joinHistory,
  lastSamples,
  runForward,
  type History,
  type Schedule,
  type Tallies,
} from './index.js';

const config = DEFAULT_CONFIG;
const empty = createSimulation({ tankCapacity: 60 }, 1);
const add = (state: SimulationState, species: 'neon_tetra' | 'guppy'): SimulationState =>
  applyAction(state, { type: 'addFish', species }).state;
const neons = add(add(empty, 'neon_tetra'), 'neon_tetra');

const hourly = (start: SimulationState, schedule: Schedule, untilTick: number): { state: SimulationState; history: History } =>
  runForward(start, { keeper: { schedule }, config, untilTick, sampleEvery: 1 });

const eveningOf = (day: number): number => (day - 1) * 24 + KEEPER_HOUR;

describe('a reading', () => {
  it('reads total ammonia and the free part of it apart, both by the litre', () => {
    const { water } = empty.resources;
    const fouled = { ...empty, resources: { ...empty.resources, ammonia: getMassFromPpm(2, water) } };
    expect(READINGS.tan.read(fouled)).toBeCloseTo(2, 10);
    expect(READINGS.nh3.read(fouled)).toBe(freeAmmoniaPpm(fouled.resources));
    expect(READINGS.nh3.read(fouled)).toBeLessThan(READINGS.tan.read(fouled));
  });

  it('counts fry among the fish', () => {
    const [mother] = neons.fish;
    const fry = { ...mother!, id: 'fry', budget: { ...mother!.budget, structure: mother!.budget.structure / 1000, maturity: 0 } };
    const spawned = { ...neons, fish: [...neons.fish, fry] };
    expect([READINGS.fish.read(spawned), READINGS.fry.read(spawned)]).toEqual([3, 1]);
  });

  it('is null where the tank has nothing to read it off', () => {
    for (const id of ['plant_cond', 'cover', 'fish_health', 'cherry_shrimp_mass'] as const) {
      expect(READINGS[id].read(empty, config)).toBeNull();
    }
  });
});

describe('a history', () => {
  const schedule: Schedule = [
    { every: 1, action: { type: 'feed', shareOfStock: 0.01 } },
    { on: 2, action: { type: 'waterChange', amount: 0.25 } },
    { on: 2, action: { type: 'dose', amountMl: 1000 } },
    { on: 3, action: { type: 'switchOff', device: 'filter', hours: 6 } },
  ];
  const { state, history } = hourly(neons, schedule, 4 * 24);

  it('has a value of every reading at every sample, the last of them the tank’s own', () => {
    for (const id of READING_IDS) {
      expect(history.readings[id]).toHaveLength(history.ticks.length);
      expect(history.readings[id].at(-1)).toBe(READINGS[id].read(state, config));
    }
    expect(history.alive).toEqual({ neon_tetra: history.ticks.map(() => 2) });
  });

  it('marks each chore done, and each refused, on the tick the keeper came to it', () => {
    expect(history.chores.map(({ tick, type }) => [tick, type])).toEqual([
      [eveningOf(1), 'feed'],
      [eveningOf(2), 'feed'],
      [eveningOf(2), 'waterChange'],
      [eveningOf(3), 'feed'],
      [eveningOf(3), 'switchOff'],
      [eveningOf(4), 'feed'],
    ]);
    expect(history.refusals.map(({ tick, type }) => [tick, type])).toEqual([[eveningOf(2), 'dose']]);
  });

  it('marks no chore that found nothing to do', () => {
    const idle = hourly(empty, [{ every: 1, action: { type: 'topOff' } }, { every: 1, action: { type: 'scrubAlgae' } }], KEEPER_HOUR);
    expect(idle.history).toMatchObject({ chores: [], refusals: [] });
  });

  it('tallies what the run’s log says happened, and its length', () => {
    expect(history.tallies.hours).toBe(4 * 24);
    expect(history.tallies.waterChangedL).toBeCloseTo(60 / 4, 0);
  });

  it('is plain data: it comes back from JSON as it went', () => {
    expect(JSON.parse(JSON.stringify(history))).toEqual(history);
  });

  it('holds 300 days of hours in a few megabytes', () => {
    const { readings, alive } = history;
    const values = (Object.keys(readings).length + Object.keys(alive).length + 1) * 300 * 24;
    expect(8 * values).toBeLessThan(4 * 2 ** 20);
  });
});

describe('joining histories', () => {
  it('counts a species 0 at the samples of the run that never held it', () => {
    const before = hourly(neons, [], 3);
    const after = hourly(add(before.state, 'guppy'), [], 5);
    expect(joinHistory(before.history, after.history).alive).toEqual({ neon_tetra: [2, 2, 2, 2, 2], guppy: [0, 0, 0, 1, 1] });
  });

  it('reads a tick both sampled as the later has it, and adds up what was done', () => {
    const before = hourly(neons, [], 3);
    const { state } = applyAction(before.state, { type: 'waterChange', amount: 0.5 }, config);
    const changed = joinHistory(before.history, historyOf(state, config, state.logs.slice(before.state.logs.length)));

    expect(changed.ticks).toEqual([1, 2, 3]);
    expect(changed.readings.tan).toEqual([...before.history.readings.tan.slice(0, 2), READINGS.tan.read(state)]);
    expect(changed.tallies).toMatchObject({ hours: 3 });
    expect(changed.tallies.waterChangedL).toBeGreaterThan(0);
  });
});

describe('the last samples of a history', () => {
  it('keeps the marks from the first of them on, and the whole run’s tallies', () => {
    const { history } = hourly(neons, [{ every: 1, action: { type: 'feed', shareOfStock: 0.01 } }], 3 * 24);
    const last = lastSamples(history, 24);

    expect(last.ticks).toEqual(history.ticks.slice(-24));
    expect(last.readings.temp).toEqual(history.readings.temp.slice(-24));
    expect(last.alive.neon_tetra).toHaveLength(24);
    expect(last.chores.map(({ tick }) => tick)).toEqual([eveningOf(3)]);
    expect(last.tallies).toEqual(history.tallies);
    expect(lastSamples(history, 1000)).toBe(history);
  });
});

describe('tallies', () => {
  const tallied = (...logs: LogEntry[]): Tallies => historyOf(empty, config, logs).tallies;

  it('counts each organism an entry accounts for, one where it names no count', () => {
    expect(
      tallied(
        createLog(1, 'simulation', 'info', 'gave birth to 4 fry', 'fry-born', 4),
        createLog(2, 'simulation', 'info', '25 eggs hatched', 'eggs-hatched', 25),
        createLog(2, 'simulation', 'info', 'Amazon Sword threw a plantlet', 'plant-propagated')
      )
    ).toMatchObject({ births: 30, deaths: 0, alerts: 0 });
  });

  it('counts a death as a death and not an alert, whatever died', () => {
    expect(
      tallied(
        createLog(1, 'simulation', 'warning', 'A died', 'fish-died'),
        createLog(1, 'simulation', 'warning', 'Java Fern died', 'plant-died'),
        createLog(1, 'simulation', 'warning', 'Nerite colony died out', 'colony-died'),
        createLog(1, 'simulation', 'warning', measured`Algae died back from ${coverage(35)} coverage`, 'algae-died'),
        createLog(2, 'nitrogen-cycle', 'warning', 'high ammonia')
      )
    ).toMatchObject({ deaths: 4, alerts: 1 });
  });

  it('counts no sale and no routine entry', () => {
    expect(tallied(createLog(1, 'user', 'info', 'Sold 25 fry', 'fry-sold', 25), createLog(1, 'user', 'info', 'Heater enabled'))).toMatchObject({
      deaths: 0,
      births: 0,
      alerts: 0,
    });
  });

  it('adds up the volume every change took out', () => {
    const change = (volume: number): LogEntry =>
      createLog(1, 'user', 'info', measured`Water change (removed ${liters(volume)}, added ${liters(99)})`, 'water-changed');
    expect(tallied(change(10), change(2.5)).waterChangedL).toBe(12.5);
  });

  it('adds up the food the keeper put in', () => {
    const { history } = hourly(neons, [{ every: 1, action: { type: 'feed', amount: 0.05 } }], 3 * 24);
    expect(history.tallies.foodFedG).toBeCloseTo(0.15, 10);
  });
});
