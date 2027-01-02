import { describe, expect, it, vi } from 'vitest';
import type { StoreApi } from 'zustand';
import { applyAction } from '../../index.js';
import { SAMPLE_HOUR, runForward } from '../../keeper/index.js';
import { READINGS } from '../../readings/index.js';
import { PRESETS, openPreset } from '../../presets/index.js';
import { readAll } from '../bands/gauges.js';
import { carryOn } from '../hands/keeping.js';
import { createLab, showsNight, type Lab } from './lab.js';
import type { RunTank } from './runner.js';
import { SAMPLE_EVERY } from '../run/sampling.js';
import type { SavedTanks, Saves } from './saves.js';
import type { LabTank } from '../terms.js';
import '../testing.js';
import { freshTank } from '../grow/fresh.js';
import { fromSave, handled, toSave } from './tank.js';

const ID = 'starter-kit';

const run: RunTank = (life, untilTick) => Promise.resolve(carryOn(life, untilTick));

function lab(runs = run, saved: SavedTanks = {}): { lab: StoreApi<Lab>; saves: Saves } {
  const saves: Saves = { load: () => Promise.resolve({ tanks: {}, outdated: [] }), keep: vi.fn(), forget: vi.fn() };
  return { lab: createLab(runs, () => {}, saves, { tanks: saved, outdated: [] }), saves };
}

const tick = (store: StoreApi<Lab>): number => store.getState().tanks[ID]!.state.tick;
const { tick: opened } = freshTank(ID).state;

describe('a preset as the lab opens it', () => {
  it.each(PRESETS.map(({ id, age }) => ({ id, age })))('$id is its grown tank, that afternoon, with what it has of thirty days', ({ id, age }) => {
    const { state, history, keeper, hour } = freshTank(id);
    const { state: grown } = openPreset(id);
    expect(state.tick).toBe(grown.tick + SAMPLE_HOUR);
    const afternoon = runForward(grown, { keeper, untilTick: state.tick }).state;
    expect(readAll(state)).toEqual(Object.fromEntries(Object.entries(readAll(afternoon)).map(([gauge, value]) => [gauge, value === null ? null : expect.closeTo(value, 6)])));

    const { ticks } = history;
    expect(ticks.at(-1)).toBe(state.tick);
    expect(state.tick - ticks[0]!).toBe(Math.min(30 * 24, age * 24 + SAMPLE_HOUR - (SAMPLE_HOUR % SAMPLE_EVERY)));
    expect(ticks.every((tick, i) => i === 0 || tick - ticks[i - 1]! === SAMPLE_EVERY)).toBe(true);
    expect(history.readings.temp.at(-1)).toBeCloseTo(READINGS.temp.read(state), 3);
    expect(hour!.tick).toBe(state.tick);
  });
});

describe('the lab', () => {
  it('carries a tank forward to the life it would have lived straight through', async () => {
    const { lab: store } = lab();
    const { state, keeper } = freshTank(ID);
    await store.getState().step(ID);
    await store.getState().forward(ID, 7);
    const straight = runForward(state, { keeper, untilTick: state.tick + 1 + 7 * 24 });
    expect(store.getState().tanks[ID]!.state).toEqual(straight.state);
    expect(store.getState().running).toBeNull();
  });

  it('records what it carries a tank through', async () => {
    const keeper = { schedule: [{ every: 1, action: { type: 'waterChange' as const, amount: 0.1 } }] };
    const { lab: store } = lab(run, { [ID]: { ...freshTank(ID), keeper } });
    await store.getState().forward(ID, 1);
    const { ticks, chores } = store.getState().tanks[ID]!.history;
    expect(ticks[0]).toBe(freshTank(ID).history.ticks[0]);
    expect(tick(store) - ticks.at(-1)!).toBeLessThan(SAMPLE_EVERY);
    expect(chores.filter(({ tick: at }) => at > opened).map(({ type }) => type)).toEqual(['waterChange']);
  });

  it('plays until it is paused', async () => {
    const { lab: store } = lab();
    store.getState().setSpeed(24);
    const over = store.getState().play(ID);
    await vi.waitUntil(() => (store.getState().tanks[ID]?.state.tick ?? 0) > opened + 8);
    store.getState().pause();
    const paused = tick(store);
    await over;
    expect(tick(store)).toBe(paused);
  });

  it('keeps every tank it carries and forgets one started over', async () => {
    const { lab: store, saves } = lab();
    await store.getState().step(ID);
    expect(saves.keep).toHaveBeenLastCalledWith(ID, store.getState().tanks[ID]);
    store.getState().startOver(ID);
    expect(store.getState().tanks[ID]).toBeUndefined();
    expect(saves.forget).toHaveBeenCalledWith(ID);
  });

  it('opens a tank begun anew on its afternoon and keeps it only from there, though its plate is left at once', async () => {
    const finish: (() => void)[] = [];
    const { lab: store, saves } = lab((...asked) => new Promise((done) => finish.push(() => void run(...asked).then(done))));
    store.getState().act(ID, { hand: 'size', settings: { gallons: 75 } });
    store.getState().pause();
    void store.getState().play('community');
    expect(saves.keep).not.toHaveBeenCalled();
    store.getState().pause();
    finish[0]!();
    await vi.waitUntil(() => tick(store) === SAMPLE_HOUR);
    expect(saves.keep).toHaveBeenLastCalledWith(ID, store.getState().tanks[ID]);
  });

  it('says a tank was kept under another simulation until something is done to it', async () => {
    const saves: Saves = { load: () => Promise.resolve({ tanks: {}, outdated: [ID] }), keep: vi.fn(), forget: vi.fn() };
    const store = createLab(run, () => {}, saves, await saves.load());
    expect(store.getState().outdated).toEqual([ID]);
    await store.getState().step(ID);
    expect(store.getState().outdated).toEqual([]);
  });

  it('says a tank has stopped when its hours cannot be run, and carries it on when they can', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    let breaks = true;
    const { lab: store } = lab((...asked) => (breaks ? Promise.reject(new Error('broken')) : run(...asked)));
    await store.getState().step(ID);
    expect(store.getState()).toMatchObject({ failed: ID, running: null, tanks: {} });
    breaks = false;
    await store.getState().step(ID);
    expect(store.getState().failed).toBeNull();

    breaks = true;
    const stood = store.getState().tanks[ID];
    await store.getState().play(ID);
    expect(store.getState()).toMatchObject({ failed: ID, running: null });
    expect(store.getState().tanks[ID]).toBe(stood);
    breaks = false;
    await store.getState().step(ID);
    expect(store.getState().failed).toBeNull();
    expect(tick(store)).toBe(stood!.state.tick + 1);
    expect(said).toHaveBeenCalledTimes(2);
    said.mockRestore();
  });

  it('shows the night but at a day a second and on the way forward', () => {
    expect(showsNight(null, 24)).toBe(true);
    expect(showsNight({ id: ID, kind: 'play' }, 6)).toBe(true);
    expect(showsNight({ id: ID, kind: 'play' }, 24)).toBe(false);
    expect(showsNight({ id: ID, kind: 'forward' }, 6)).toBe(false);
  });
});

it('a tank that keeps next to none of its log still counts what each run adds to it', async () => {
  const { state, keeper } = freshTank(ID);
  const brief = applyAction(state, { type: 'setLogLimit', limit: 1 }).state;
  const [whole, cut] = await Promise.all([state, brief].map((from) => run({ state: from, keeper }, state.tick + 7 * 24)));
  expect(whole!.state.logs.length).toBeGreaterThan(1);
  expect(cut!.state.logs).toEqual(whole!.state.logs.slice(-1));
  expect(cut!.history).toEqual(whole!.history);
});

it('a save opens as the tank it was, and one from another version does not', () => {
  const tank = freshTank(ID);
  const saved = structuredClone(toSave(tank));
  expect(fromSave(saved)).toEqual(tank);
  expect(fromSave({ ...saved, save: saved.save + 1 })).toBeNull();
  expect(fromSave({ ...saved, engine: saved.engine - 1 })).toBeNull();
  expect(fromSave(undefined)).toBeNull();
});

describe('a fault of the simulation', () => {
  const fresh = (): LabTank => freshTank(ID);
  const withHeater = (targetTemperature: number): LabTank => {
    const { state } = fresh();
    return { ...fresh(), state: { ...state, equipment: { ...state.equipment, heater: { enabled: true, targetTemperature, wattage: 1e5 } } } };
  };
  const scalding = (): LabTank => ({ ...fresh(), state: { ...fresh().state, environment: { ...fresh().state.environment, tapWaterTemperature: 95 } } });
  const CHANGE = { hand: 'waterChange', settings: { share: 0.6, vacuum: 0 } } as const;

  it('stays on the tank while it goes on, is told on the console each hour, and is gone a day after it stops', async () => {
    const told = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { lab: store } = lab(run, { [ID]: withHeater(80) });
    await store.getState().step(ID);
    await store.getState().step(ID);
    expect(store.getState().tanks[ID]!.faults).toMatchObject([{ stock: 'temperature', bound: 'max', told: { cause: 'heater' }, since: opened + 1, last: opened + 2 }]);
    expect(told.mock.calls).toMatchObject([1, 2].map(() => [expect.stringContaining('heater'), { resource: 'temperature', cause: 'heater' }]));

    store.getState().act(ID, { hand: 'heater', settings: { enabled: true, targetTemperature: 25, wattage: 100 } });
    await store.getState().step(ID);
    expect(store.getState().tanks[ID]!.faults).toMatchObject([{ last: opened + 2 }]);
    await store.getState().forward(ID, 1);
    expect(store.getState().tanks[ID]!.faults).toEqual([]);
    told.mockRestore();
  });

  it('met on the way ahead is told when the tank gets there, until it is dismissed or a hand is laid on the tank', async () => {
    const told = vi.spyOn(console, 'error').mockImplementation(() => {});
    const keeper = { schedule: [{ on: Math.floor(opened / 24) + 2, action: { type: 'waterChange' as const, amount: 0.6 } }] };
    const ranAhead = async (): Promise<StoreApi<Lab>> => {
      const { lab: store } = lab(run, { [ID]: { ...scalding(), keeper } });
      await store.getState().forward(ID, 30);
      const { faults, state } = store.getState().tanks[ID]!;
      expect(faults).toMatchObject([{ stock: 'temperature', told: { cause: 'keeper' }, ahead: 1 }]);
      expect(state.tick - faults[0]!.last).toBeGreaterThan(24);
      await store.getState().step(ID);
      expect(store.getState().tanks[ID]!.faults).toEqual(faults);
      return store;
    };
    const dismissing = await ranAhead();
    dismissing.getState().dismiss(ID);
    expect(dismissing.getState().tanks[ID]!.faults).toEqual([]);
    const acting = await ranAhead();
    expect(acting.getState().act(ID, { hand: 'heater', settings: { enabled: true, targetTemperature: 20, wattage: 100 } })).toBe(true);
    expect(acting.getState().tanks[ID]!.faults).toEqual([]);
    told.mockRestore();
  });

  it('of an act is the hand’s, and is told on the console once it is done and not while it is tried', () => {
    const told = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(handled(scalding(), CHANGE).faults).toMatchObject([{ stock: 'temperature', told: { cause: 'hand' }, last: opened }]);
    expect(told).not.toHaveBeenCalled();
    const { lab: store } = lab(run, { [ID]: scalding() });
    store.getState().act(ID, CHANGE);
    expect(store.getState().tanks[ID]!.faults).toHaveLength(1);
    expect(told).toHaveBeenCalledTimes(1);
    told.mockRestore();
  });
});
