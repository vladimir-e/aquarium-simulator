import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tankOf } from '../testing.js';
import { startForesight, startRunner, type Asked } from './runner.js';

const started: EventTarget[] = [];

/** A worker that takes what it is asked and never answers. */
class Silent extends EventTarget {
  postMessage = vi.fn();
  terminate = vi.fn();
  constructor() {
    super();
    started.push(this);
  }
}

beforeEach(() => {
  started.length = 0;
  vi.stubGlobal('Worker', Silent);
});
afterEach(() => vi.unstubAllGlobals());

const breakLast = (): void => void started.at(-1)!.dispatchEvent(new Event('error'));
const STATE = tankOf({});
const KEEPER = { schedule: [] };

describe('a worker that breaks', () => {
  it('fails the run it was asked for, and the next is asked of another', async () => {
    const run = startRunner();
    const first = run(STATE, KEEPER, 24);
    breakLast();
    await expect(first).rejects.toThrow('did not load');
    void run(STATE, KEEPER, 24);
    expect(started).toHaveLength(2);
  });

  it('fails a run asked for after it broke only if the next breaks too', async () => {
    const run = startRunner();
    breakLast();
    const second = run(STATE, KEEPER, 24);
    breakLast();
    await expect(second).rejects.toThrow();
    expect(started).toHaveLength(2);
  });

  it('says which two days it could not run, and goes on to the next', async () => {
    const foresee = startForesight();
    const seen = vi.fn();
    const ask = (key: string): Asked => ({ key, state: () => STATE, keeper: KEEPER, seen: (run) => seen(key, run) });
    vi.stubGlobal('navigator', { hardwareConcurrency: 1 });
    foresee([ask('first'), ask('second')]);
    breakLast();
    await vi.waitFor(() => expect(seen).toHaveBeenCalledWith('first', null));
    await vi.waitFor(() => expect(started).toHaveLength(2));
    breakLast();
    await vi.waitFor(() => expect(seen).toHaveBeenCalledWith('second', null));
  });
});
