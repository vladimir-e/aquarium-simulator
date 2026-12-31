import { describe, expect, it, vi } from 'vitest';
import type { StoreApi } from 'zustand';
import { DEFAULT_CONFIG } from '../../index.js';
import { runForward } from '../../keeper/index.js';
import { openPreset } from '../../presets/index.js';
import { createLab, showsNight, type Lab } from './lab.js';
import type { RunTank } from './runner.js';
import type { Saves } from './saves.js';
import { fromSave, freshTank, toSave } from './tank.js';

const ID = 'starter-kit';

const run: RunTank = (state, keeper, untilTick) =>
  Promise.resolve(runForward(state, { keeper, config: DEFAULT_CONFIG, untilTick, sampleEvery: 3 }));

function lab(): { lab: StoreApi<Lab>; saves: Saves } {
  const saves: Saves = { load: () => Promise.resolve({}), keep: vi.fn(), forget: vi.fn() };
  return { lab: createLab(run, () => {}, saves), saves };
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
    expect(store.getState().tanks[ID]!.state).toEqual(straight.state);
    expect(store.getState().running).toBeNull();
  });

  it('records what it carries a tank through', async () => {
    const { lab: store } = lab();
    await store.getState().open(ID);
    await store.getState().forward(ID, 1);
    const { ticks, chores } = store.getState().tanks[ID]!.history;
    expect(ticks[0]).toBe(grown);
    expect(ticks.at(-1)).toBe(tick(store));
    expect(chores.length).toBeGreaterThan(0);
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

  it('shows the night but at a day a second and on the way forward', () => {
    expect(showsNight(null, 24)).toBe(true);
    expect(showsNight({ id: ID, kind: 'play' }, 6)).toBe(true);
    expect(showsNight({ id: ID, kind: 'play' }, 24)).toBe(false);
    expect(showsNight({ id: ID, kind: 'forward' }, 6)).toBe(false);
  });
});

it('a save opens as the tank it was, and one from another version does not', () => {
  const tank = freshTank(ID);
  const saved = structuredClone(toSave(tank));
  expect(fromSave(saved)).toEqual(tank);
  expect(fromSave({ ...saved, save: saved.save + 1 })).toBeNull();
  expect(fromSave({ ...saved, engine: saved.engine - 1 })).toBeNull();
  expect(fromSave(undefined)).toBeNull();
});
