import { describe, it, expect } from 'vitest';
import {
  applyAction,
  createSimulation,
  type LogEntry,
  type SimulationState,
} from '../simulation/index.js';
import { KEEPER_HOUR, historyOf, joinHistory, lastSamples, runForward, type History, type Schedule } from './index.js';
import type { Tallies } from './tallies.js';
import { READINGS, READING_IDS } from '../readings/index.js';

const empty = createSimulation({ tankCapacity: 60 }, 1);
const add = (state: SimulationState, species: 'neon_tetra' | 'guppy'): SimulationState =>
  applyAction(state, { type: 'addFish', species }).state;
const neons = add(add(empty, 'neon_tetra'), 'neon_tetra');

const hourly = (start: SimulationState, schedule: Schedule, untilTick: number): { state: SimulationState; history: History } =>
  runForward(start, { keeper: { schedule }, untilTick, sampleEvery: 1 });

const eveningOf = (day: number): number => (day - 1) * 24 + KEEPER_HOUR;

describe('a history', () => {
  const schedule: Schedule = [
    { every: 1, action: { type: 'feed', shareOfStock: 0.01 } },
    { on: 2, action: { type: 'waterChange', amount: 0.25 } },
    { on: 2, action: { type: 'dose', amountMl: 1000 } },
    { on: 3, action: { type: 'cutPower', device: 'filter', hours: 6 } },
  ];
  const { state, history } = hourly(neons, schedule, 4 * 24);

  it('has a value of every reading at every sample, the last of them the tank’s own', () => {
    for (const id of READING_IDS) {
      expect(history.readings[id]).toHaveLength(history.ticks.length);
      expect(history.readings[id].at(-1)).toBe(READINGS[id].read(state));
    }
    expect(history.alive).toEqual({ neon_tetra: history.ticks.map(() => 2) });
  });

  it('marks each chore done, and each refused, on the tick the keeper came to it', () => {
    expect(history.chores.map(({ tick, type }) => [tick, type])).toEqual([
      [eveningOf(1), 'feed'],
      [eveningOf(2), 'feed'],
      [eveningOf(2), 'waterChange'],
      [eveningOf(3), 'feed'],
      [eveningOf(3), 'cutPower'],
      [eveningOf(4), 'feed'],
    ]);
    expect(history.refusals.map(({ tick, type }) => [tick, type])).toEqual([[eveningOf(2), 'dose']]);
  });

  it('reads each sample as the tank stands: a lamp its outage gives back reads lit on the hour it last ran dark', () => {
    const lit = createSimulation({ tankCapacity: 60, light: { enabled: true, par: 40, schedule: { startHour: 0, duration: 24 } } }, 1);
    const out: Schedule = [{ on: 1, action: { type: 'cutPower', device: 'light', hours: 3 } }];
    const { ticks, readings } = hourly(lit, out, 48).history;
    const at = (hour: number): number => readings.light[ticks.indexOf(eveningOf(1) + hour)]!;
    const last = runForward(lit, { keeper: { schedule: out }, untilTick: eveningOf(1) + 3 }).state;
    expect([at(1), at(2)]).toEqual([0, 0]);
    expect(at(3)).toBe(at(4));
    expect(at(3)).toBeGreaterThan(0);
    expect(last.lightByHour[last.tick % 24]).toBe(0);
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
});

describe('joining histories', () => {
  it('counts a species 0 at the samples of the run that never held it', () => {
    const before = hourly(neons, [], 3);
    const after = hourly(add(before.state, 'guppy'), [], 5);
    expect(joinHistory(before.history, after.history).alive).toEqual({ neon_tetra: [2, 2, 2, 2, 2], guppy: [0, 0, 0, 1, 1] });
  });

  it('reads a tick both sampled as the later has it, and adds up what was done', () => {
    const before = hourly(neons, [], 3);
    const { state, logs } = applyAction(before.state, { type: 'waterChange', amount: 0.5 });
    const changed = joinHistory(before.history, historyOf(state, { before: before.state, logs }));

    expect(changed.ticks).toEqual([1, 2, 3]);
    expect(changed.readings.tan).toEqual([...before.history.readings.tan.slice(0, 2), READINGS.tan.read(state)]);
    expect(changed.tallies).toMatchObject({ hours: 3 });
    expect(changed.tallies.waterChangedL).toBeGreaterThan(0);
  });

  it('refuses a later one that starts before the earlier ends', () => {
    const first = hourly(neons, [], 5).history;
    const rerun = hourly(hourly(neons, [], 2).state, [], 5).history;
    expect(() => joinHistory(first, rerun)).toThrow(RangeError);
  });

  it('forgets a species that came and went between samples', () => {
    const { state: stood, history } = hourly(empty, [], 1);
    const added = add(stood, 'neon_tetra');
    const removed = applyAction(added, { type: 'removeFish', fishId: added.fish[0]!.id }).state;
    const during = joinHistory(history, historyOf(added));
    expect(during.alive).toEqual({ neon_tetra: [1] });
    expect(joinHistory(during, historyOf(removed)).alive).toEqual({});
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

  it('forgets a species none of them holds', () => {
    const { state, history } = hourly(add(empty, 'guppy'), [], 2);
    const later = hourly({ ...state, fish: neons.fish }, [], 4).history;
    expect(Object.keys(lastSamples(joinHistory(history, later), 2).alive)).toEqual(['neon_tetra']);
  });
});

describe('tallies', () => {
  const line = (message: string): Pick<LogEntry, 'tick' | 'source' | 'severity' | 'message'> => ({ tick: 1, source: 'simulation', severity: 'info', message });
  const tallied = (...logs: LogEntry[]): Tallies => historyOf(empty, { before: empty, logs }).tallies;

  it('counts each organism an entry accounts for, one where it names no count', () => {
    expect(
      tallied(
        { ...line('gave birth to 4 fry'), event: 'fry-born', count: 4 },
        { ...line('25 eggs hatched'), event: 'eggs-hatched', count: 25 },
        { ...line('Amazon Sword threw a plantlet'), event: 'plant-propagated' }
      )
    ).toMatchObject({ births: 30, deaths: 0, alerts: 0 });
  });

  it('counts a death as a death and not an alert, whatever died', () => {
    const { plants } = applyAction(empty, { type: 'addPlant', species: 'java_fern' }).state;
    const stocked = applyAction(neons, { type: 'addColony', species: 'nerite', count: 5 }).state;
    const load = { ammonia: 1e4, nitrite: 1e4, nitrate: 1e4, co2: 0 };
    const film = { ...stocked.algae.film, condition: 0, budget: { ...stocked.algae.film.budget, structure: 5 } };
    const doomed: SimulationState = {
      ...stocked,
      plants: plants.map((plant) => ({ ...plant, condition: 0, budget: { ...plant.budget, reserve: 0 } })),
      fish: stocked.fish.map((fish) => ({ ...fish, health: 0.01, load })),
      colonies: stocked.colonies.map((colony) => ({ ...colony, condition: 0.01, load })),
      algae: { ...stocked.algae, film },
      resources: { ...stocked.resources, oxygen: 0, ammonia: 1e6, kh: 0, gh: 0 },
    };
    const { state, history } = hourly(doomed, [], 1);
    expect(Object.values(state.deaths).map(({ count }) => count)).toEqual([neons.fish.length, 1, 1, 1]);
    expect(Object.values(state.deaths).map(({ last }) => last)).toEqual([1, 1, 1, 1]);
    expect(history.tallies.deaths).toBe(neons.fish.length + 3);
    expect(history.tallies.alerts).toBe(state.logs.filter(({ severity, event }) => severity === 'warning' && event === undefined).length);
  });

  it('counts no sale and no routine entry', () => {
    expect(tallied({ ...line('Sold 25 fry'), event: 'fry-sold', count: 25 }, line('Heater enabled'))).toMatchObject({
      deaths: 0,
      births: 0,
      alerts: 0,
    });
  });

  it('adds up the volume every change took out', () => {
    const change = (liters: number): LogEntry => ({
      ...line('Water change (removed {0}, added {1})'),
      quantities: [{ kind: 'volume', liters }, { kind: 'volume', liters: 99 }],
      event: 'water-changed',
      tapKh: 4,
    });
    expect(tallied(change(10), change(2.5)).waterChangedL).toBe(12.5);
  });

  it('adds up the food the keeper put in', () => {
    const { history } = hourly(neons, [{ every: 1, action: { type: 'feed', amount: 0.05 } }], 3 * 24);
    expect(history.tallies.foodFedG).toBeCloseTo(0.15, 10);
  });
});
