// @vitest-environment happy-dom
import * as idb from 'idb-keyval';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { freshTank } from '../grow/fresh.js';
import '../testing.js';
import { browserSaves } from './saves.js';
import { toSave } from './tank.js';

vi.mock('idb-keyval', () => ({ createStore: vi.fn(), set: vi.fn(), del: vi.fn(), getMany: vi.fn() }));
const [set, del, getMany] = [vi.mocked(idb.set), vi.mocked(idb.del), vi.mocked(idb.getMany)];

const [ONE, OTHER] = ['bare', 'nano-shrimp'] as const;
const MINUTE = 60_000;

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  del.mockResolvedValue();
});
afterEach(() => vi.useRealTimers());

const isTold = vi.fn();
const pass = (ms = MINUTE): Promise<unknown> => vi.advanceTimersByTimeAsync(ms);

it('says once that a store takes nothing, and never that it does until it has', async () => {
  set.mockRejectedValue(new Error('full'));
  const saves = browserSaves(isTold);
  saves.keep(ONE, freshTank(ONE));
  await pass();
  saves.forget(OTHER);
  window.dispatchEvent(new Event('pagehide'));
  await pass();
  saves.keep(OTHER, freshTank(OTHER));
  await pass();
  expect(isTold.mock.calls).toEqual([[true]]);
});

it('tries a tank that was not kept again until it is, as it then stands', async () => {
  set.mockRejectedValueOnce(new Error('busy')).mockResolvedValue();
  const saves = browserSaves(isTold);
  saves.keep(ONE, freshTank(ONE));
  await pass();
  expect(isTold.mock.calls).toEqual([[true], [false]]);
  expect(set.mock.calls.map(([id]) => id)).toEqual([ONE, ONE]);
  await pass();
  expect(set).toHaveBeenCalledTimes(2);
});

it('tries no more than once in five seconds while the store takes nothing, however often the tank changes', async () => {
  const at: number[] = [];
  set.mockImplementation(() => {
    at.push(Date.now());
    return Promise.reject(new Error('full'));
  });
  const saves = browserSaves(isTold);
  for (let i = 0; i < 300; i++) {
    saves.keep(ONE, freshTank(ONE));
    if (i === 150) saves.forget(OTHER);
    await pass(100);
  }
  expect(at.length).toBeGreaterThan(3);
  for (const [i, each] of at.slice(1).entries()) expect(each - at[i]!).toBeGreaterThanOrEqual(5000);
});

it('is content again once the only tank it could not keep is started over', async () => {
  set.mockRejectedValue(new Error('full'));
  const saves = browserSaves(isTold);
  saves.keep(ONE, freshTank(ONE));
  await pass(1000);
  saves.forget(ONE);
  await pass();
  expect(isTold.mock.calls).toEqual([[true], [false]]);
});

it('says nothing of a tank forgotten before the store refused it', async () => {
  let fail = (): void => {};
  set.mockImplementationOnce(() => new Promise((_, no) => (fail = (): void => no(new Error('full')))));
  const saves = browserSaves(isTold);
  saves.keep(ONE, freshTank(ONE));
  await pass(1000);
  saves.forget(ONE);
  await pass(10);
  fail();
  await pass();
  expect(isTold).not.toHaveBeenCalled();
});

it('does not bring back a tank forgotten while it was being kept', async () => {
  let fail = (): void => {};
  set.mockImplementationOnce(() => new Promise((_, no) => (fail = (): void => no(new Error('full')))));
  const saves = browserSaves(isTold);
  saves.keep(ONE, freshTank(ONE));
  await pass(1000);
  saves.forget(ONE);
  fail();
  await pass();
  expect(set).toHaveBeenCalledTimes(1);
  expect(del).toHaveBeenCalled();
});

it('tells the tanks it can carry on from those another version kept', async () => {
  const saved = toSave(freshTank(ONE));
  getMany.mockImplementation((ids) => Promise.resolve(ids.map((id) => (id === ONE ? saved : id === OTHER ? { ...saved, engine: saved.engine - 1 } : undefined))));
  expect(await browserSaves(isTold).load()).toEqual({ tanks: { [ONE]: freshTank(ONE) }, outdated: [OTHER] });
});
