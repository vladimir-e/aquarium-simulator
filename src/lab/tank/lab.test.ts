import { describe, expect, it, vi } from 'vitest';
import type { StoreApi } from 'zustand';
import { DEFAULT_CONFIG } from '../../index.js';
import { runForward } from '../../keeper/index.js';
import { openPreset } from '../../presets/index.js';
import { createLab, showsNight, type Lab } from './lab.js';
import type { RunTank } from './runner.js';
import { SAMPLE_EVERY } from './sampling.js';
import type { SavedTanks, Saves } from './saves.js';
import { KEPT_LOGS, carried, fromSave, freshTank, toSave } from './tank.js';

const ID = 'starter-kit';

const run: RunTank = (state, keeper, untilTick) =>
  Promise.resolve(runForward(state, { keeper, config: DEFAULT_CONFIG, untilTick, sampleEvery: SAMPLE_EVERY }));

function lab(runs = run, saved: SavedTanks = {}): { lab: StoreApi<Lab>; saves: Saves } {
  const saves: Saves = { load: () => Promise.resolve({}), keep: vi.fn(), forget: vi.fn() };
  return { lab: createLab(runs, () => {}, saves, saved), saves };
}

const tick = (store: StoreApi<Lab>): number => store.getState().tanks[ID]!.state.tick;
const grown = openPreset(ID).state.tick;

describe('the lab', () => {
  it('opens a tank in the afternoon of the day it was grown to, and leaves it there', async () => {
    const { lab: store } = lab();
    await store.getState().open(ID);
    expect(tick(store)).toBe(grown + 14);
    await store.getState().open(ID);
    expect(tick(store)).toBe(grown + 14);
  });

  it('carries a tank forward to the life it would have lived straight through', async () => {
    const { lab: store } = lab();
    await store.getState().open(ID);
    const { state, keeper } = store.getState().tanks[ID]!;
    await store.getState().step(ID);
    await store.getState().forward(ID, 7);
    const straight = runForward(state, { keeper, config: DEFAULT_CONFIG, untilTick: state.tick + 1 + 7 * 24 });
    expect(store.getState().tanks[ID]!.state).toEqual({ ...straight.state, logs: straight.state.logs.slice(-KEPT_LOGS) });
    expect(store.getState().running).toBeNull();
  });

  it('records what it carries a tank through', async () => {
    const keeper = { schedule: [{ every: 1, action: { type: 'waterChange' as const, amount: 0.1 } }] };
    const { lab: store } = lab(run, { [ID]: { ...freshTank(ID), keeper } });
    await store.getState().forward(ID, 1);
    const { ticks, chores } = store.getState().tanks[ID]!.history;
    expect(ticks[0]).toBe(grown);
    expect(tick(store) - ticks.at(-1)!).toBeLessThan(SAMPLE_EVERY);
    expect(chores.map(({ type }) => type)).toEqual(['waterChange']);
  });

  it('plays until it is paused', async () => {
    const { lab: store } = lab();
    await store.getState().open(ID);
    store.getState().setSpeed(24);
    const over = store.getState().play(ID);
    await vi.waitUntil(() => tick(store) > grown + 14 + 8);
    store.getState().pause();
    const paused = tick(store);
    await over;
    expect(tick(store)).toBe(paused);
  });

  it('keeps every tank it carries and forgets one started over', async () => {
    const { lab: store, saves } = lab();
    await store.getState().open(ID);
    expect(saves.keep).toHaveBeenLastCalledWith(ID, store.getState().tanks[ID]);
    store.getState().startOver(ID);
    expect(store.getState().tanks[ID]).toBeUndefined();
    expect(saves.forget).toHaveBeenCalledWith(ID);
  });

  it('says a tank has stopped when its hours cannot be run, and carries it on when they can', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    let breaks = true;
    const { lab: store } = lab((...asked) => (breaks ? Promise.reject(new Error('broken')) : run(...asked)));
    await store.getState().open(ID);
    expect(store.getState()).toMatchObject({ failed: ID, running: null, tanks: {} });
    breaks = false;
    await store.getState().open(ID);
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

it('a tank carries the end of its log and no more, and still counts what each run adds to it', async () => {
  const tank = freshTank(ID);
  const entry = { tick: 0, source: 'user' as const, severity: 'info' as const, message: 'an old one' };
  const long = { ...tank, state: { ...tank.state, logs: Array.from({ length: KEPT_LOGS * 3 }, () => entry) } };
  const [from, to] = await Promise.all([tank, long].map(({ state, keeper }) => run(state, keeper, state.tick + 7 * 24)));
  const after = carried(long, to!);
  expect(after.state.logs).toEqual(to!.state.logs.slice(-KEPT_LOGS));
  expect(to!.history.tallies).toEqual(from!.history.tallies);
  const next = await run(after.state, tank.keeper, after.state.tick + 7 * 24);
  const straight = await run(to!.state, tank.keeper, after.state.tick + 7 * 24);
  expect(next.history).toEqual(straight.history);
});

it('a save opens as the tank it was, and one from another version does not', () => {
  const tank = freshTank(ID);
  const saved = structuredClone(toSave(tank));
  expect(fromSave(saved)).toEqual(tank);
  expect(fromSave({ ...saved, save: saved.save + 1 })).toBeNull();
  expect(fromSave({ ...saved, engine: saved.engine - 1 })).toBeNull();
  expect(fromSave(undefined)).toBeNull();
});
