import { describe, expect, it } from 'vitest';
import { produce } from 'immer';
import { applyAction } from '../actions/index.js';
import { createSimulation } from '../create-simulation.js';
import { stockColony } from '../livestock/colonies/body.js';
import { runHour, type Hour } from '../hour/tick.js';
import type { SimulationState } from './state.js';
import { fishRecord, holdingEggs } from '../tests/fish.js';
import { floraTank } from '../tests/flora.js';
import { faultText, unmoved, type Fault } from './effects.js';
import type { LogEntry } from './logging.js';
import { closeLog, DEFAULT_LOG_LIMIT } from './tank-log.js';

const tank = createSimulation({ tankCapacity: 50 }, 1);
const limited = (limit: number | null, state = tank): SimulationState => applyAction(state, { type: 'setLogLimit', limit }).state;
const fed = (state: SimulationState, times: number): SimulationState =>
  Array.from({ length: times }, (_, i) => 0.001 * (i + 1)).reduce((now, amount) => applyAction(now, { type: 'feed', amount }).state, state);

describe('a tank’s log', () => {
  it('keeps its latest lines up to the limit, a new tank’s among them', () => {
    expect(tank.logLimit).toBe(DEFAULT_LOG_LIMIT);
    const all = fed(limited(null), DEFAULT_LOG_LIMIT + 20).logs;
    expect(all).toHaveLength(DEFAULT_LOG_LIMIT + 22);
    expect(fed(tank, DEFAULT_LOG_LIMIT + 20).logs).toEqual(all.slice(-DEFAULT_LOG_LIMIT));
  });

  it('is cut at once by a lower limit, and keeps more from then on under a higher', () => {
    const full = fed(tank, 30);
    const { state: cut, logs } = applyAction(full, { type: 'setLogLimit', limit: 5 });
    expect(logs).toMatchObject([{ source: 'user', event: 'log-limit-set', from: DEFAULT_LOG_LIMIT, to: 5 }]);
    expect(cut.logs).toEqual([...full.logs.slice(-4), ...logs]);
    expect(fed(cut, 10).logs).toHaveLength(5);

    const raised = limited(8, cut);
    expect(raised.logs).toHaveLength(6);
    expect(fed(raised, 10).logs).toHaveLength(8);
    expect(limited(0, full).logs).toEqual([]);
  });

  it('refuses a limit that is no number of lines, and is left alone by the one it has', () => {
    for (const limit of [-1, 1.5, NaN, Infinity, '5' as unknown as number, undefined as unknown as number]) {
      expect(applyAction(tank, { type: 'setLogLimit', limit })).toMatchObject({ outcome: 'refused', logs: [] });
    }
    const same = applyAction(tank, { type: 'setLogLimit', limit: DEFAULT_LOG_LIMIT });
    expect(same).toMatchObject({ outcome: 'idle', logs: [] });
    expect(same.state).toBe(tank);
  });

  it('hands back every line an act or an hour writes, whatever the tank keeps', () => {
    const silent = limited(0);
    const act = applyAction(silent, { type: 'feed', amount: 1 });
    expect(act.logs).toMatchObject([{ event: 'fed' }]);
    expect(act.state.logs).toEqual([]);

    const low = produce(silent, (draft) => void (draft.resources.water = 5));
    const { logs, end } = runHour(low);
    expect(logs).toMatchObject([{ source: 'evaporation', severity: 'warning' }]);
    expect(end.logs).toEqual([]);
    expect(runHour(end).logs).toEqual([]);
  });

  it('takes an hour’s lines as the hour runs: the dead, the hatched, the laid, the outages that are up, the alerts and then the faults', () => {
    const dying = (organism: { condition: number; budget: { reserve: number } }): void => {
      organism.condition = 1e-9;
      organism.budget.reserve = 0;
    };
    const planted = applyAction(floraTank({ algae: { film: 20 } }), { type: 'addPlant', species: 'java_fern' }).state;
    const troubled = produce(planted, (draft) => {
      draft.plants.forEach(dying);
      dying(draft.algae.film);
      draft.colonies = [{ ...stockColony('cherry_shrimp', 1), condition: 1e-9 }];
      draft.fish = [
        fishRecord({ id: 'dying', health: 1e-9 }),
        holdingEggs(fishRecord({ id: 'mother', sex: 'female' }), 500),
        holdingEggs(fishRecord({ id: 'father' }), 500),
      ];
      draft.clutches = [{ id: 'due', species: 'neon_tetra', eggs: 500, development: 1 }];
      draft.equipment.filter.outUntil = draft.tick + 1;
      draft.resources.water = 5;
      draft.resources.temperature = 49.9;
      Object.assign(draft.equipment.heater, { enabled: true, targetTemperature: 90, wattage: 5000 });
    });
    const { logs, end, flora } = runHour(troubled);
    const events = logs.map(({ event }) => event ?? 'alert');
    expect(events.filter((event, i) => event !== events[i - 1])).toEqual([
      'plant-died',
      'algae-died',
      'colony-died',
      'fish-died',
      'eggs-hatched',
      'eggs-laid',
      'power-restored',
      'alert',
      'fault',
    ]);
    expect(end.logs).toEqual([...troubled.logs, ...logs]);
    expect(flora.state.logs).toBe(troubled.logs);
  });
});

describe('a fault on the log', () => {
  const boiling = produce(createSimulation({ tankCapacity: 50, initialTemperature: 49.9 }, 1), (draft) => {
    Object.assign(draft.equipment.heater, { targetTemperature: 90, wattage: 5000 });
  });
  function hours(from: SimulationState, count: number): Hour[] {
    const run = [runHour(from)];
    while (run.length < count) run.push(runHour(run.at(-1)!.end));
    return run;
  }
  const errors = ({ logs }: { logs: readonly LogEntry[] }): LogEntry[] => logs.filter(({ severity }) => severity === 'error');

  it('is one line for as long as it comes back every hour, every hour handing it back', () => {
    const run = hours(boiling, 12);
    expect(run.every(({ faults }) => faults.length === 1)).toBe(true);
    expect(run.map((hour) => errors(hour).length)).toEqual([1, ...Array<number>(11).fill(0)]);
    expect(errors(run.at(-1)!.end)).toEqual([
      expect.objectContaining({
        tick: boiling.tick + 1,
        source: 'heater',
        message: faultText(run[0]!.faults[0]!),
        event: 'fault',
        resource: 'temperature',
        cause: 'heater',
        hours: 12,
        last: boiling.tick + 12,
      }),
    ]);
  });

  it('is another line once an hour has passed without it', () => {
    const { end } = hours(boiling, 3).at(-1)!;
    const rested = runHour(produce(end, (draft) => void (draft.equipment.heater.enabled = false))).end;
    const again = hours(produce(rested, (draft) => void Object.assign(draft.equipment.heater, { enabled: true })), 2).at(-1)!.end;
    expect(errors(again)).toMatchObject([
      { tick: boiling.tick + 1, hours: 3, last: boiling.tick + 3 },
      { tick: boiling.tick + 5, hours: 2, last: boiling.tick + 6 },
    ]);
  });

  it('is handed back the same whatever the tank keeps, and however often its log is cleared', () => {
    const lines = (from: SimulationState, clear = false): LogEntry[][] => {
      let state = from;
      return Array.from({ length: 12 }, () => {
        const { logs, end } = runHour(state);
        state = clear ? { ...end, logs: [] } : end;
        return [...logs];
      });
    };
    const whole = lines({ ...boiling, logLimit: null });
    expect(whole.flat()).toHaveLength(1);
    for (const logLimit of [0, 5]) expect(lines({ ...boiling, logLimit })).toEqual(whole);
    expect(lines(boiling, true)).toEqual(whole);
  });

  it('is another line once it goes past the other bound', () => {
    const asked = (past: number): Fault[] => [{ resource: 'temperature', past, bound: past > 0 ? 'max' : 'min', cause: 'heater' }];
    const over = closeLog({ ...unmoved(tank), faults: asked(2) }).state;
    const { state, logs } = closeLog({ ...unmoved({ ...over, tick: over.tick + 1 }), faults: [...asked(1), ...asked(-1)] });
    expect(logs).toMatchObject([{ bound: 'min', hours: 1 }]);
    expect(errors(state)).toMatchObject([{ bound: 'max', hours: 2 }, { bound: 'min', hours: 1 }]);
  });

  const spoil = (state: SimulationState): SimulationState => applyAction(state, { type: 'doseAmmonia', ppm: 1e308 }).state;

  it('is told once of an act that is done over in the same hour, or in the next', () => {
    expect(errors(spoil(spoil(tank)))).toMatchObject([{ source: 'keeper', resource: 'ammonia', part: 'doseAmmonia', hours: 1, last: tank.tick }]);
    expect(errors(spoil(runHour(spoil(tank)).end))).toMatchObject([{ tick: tank.tick, hours: 2, last: tank.tick + 1 }]);
  });

  it('leaves the tank the same object under an act that does nothing', () => {
    const faulty = spoil(tank);
    expect(faulty.standingFaults).toHaveLength(1);
    for (const ppm of [0, NaN]) expect(applyAction(faulty, { type: 'doseAmmonia', ppm }).state).toBe(faulty);
  });
});
